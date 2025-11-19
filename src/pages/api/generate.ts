/* eslint-env node */

import { v4 } from 'uuid';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb'
    }
  }
}

type NextApiRequest = {
  method?: string;
  body?: any;
};

type NextApiResponse<Data = any> = {
  status: (statusCode: number) => NextApiResponse<Data>;
  json: (body: Data) => void;
};

interface RunwareSuccessResponse {
  data?: Array<{
    imageURL?: string;
    taskType?: string;
    imageUUID?: string;
    taskUUID?: string;
    NSFWContent?: boolean;
    cost?: number;
    seed?: number;
  }>;
}

type BinaryBuffer = {
  length: number;
  [index: number]: number;
  readUInt32BE(offset: number): number;
  readUInt16BE(offset: number): number;
  toString(encoding?: string): string;
};

declare const Buffer: {
  from(data: string, encoding?: string): BinaryBuffer;
  from(data: ArrayBuffer | Uint8Array): BinaryBuffer;
};

declare const process: {
  env: Record<string, string | undefined>;
};

const RUNWARE_ENDPOINT =
  process.env.RUNWARE_API_URL ?? "https://api.runware.ai/v1/tasks";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const apiKey = process.env.RUNWARE_API_KEY;
    if (!apiKey) {
      return res
        .status(500)
        .json({ error: "RUNWARE_API_KEY is not configured on the server." });
    }

    const { imageBase64, width, height, positivePrompt = "Fill" } =
      req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({ error: "imageBase64 is required." });
    }

    // Store original target dimensions (user's requested size)
    const originalTargetWidth = Number(width);
    const originalTargetHeight = Number(height);

    if (!originalTargetWidth || !originalTargetHeight) {
      return res
        .status(400)
        .json({ error: "Both width and height must be provided." });
    }

    // Get original image dimensions
    const { originalWidth, originalHeight, mimeType } =
      getImageMetadata(imageBase64);

    console.log("Original image dimensions:", {
      originalWidth,
      originalHeight,
      targetWidth: originalTargetWidth,
      targetHeight: originalTargetHeight,
      mimeType,
    });

    // Step 1: Resize uploaded image to fit within target dimensions while maintaining aspect ratio
    // Neither dimension should exceed targetWidth/targetHeight
    const { fitWidth, fitHeight } = calculateFitDimensions(
      originalWidth,
      originalHeight,
      originalTargetWidth,
      originalTargetHeight
    );

    let processedImageBase64 = imageBase64;
    if (fitWidth !== originalWidth || fitHeight !== originalHeight) {
      console.log("Resizing image to fit:", { fitWidth, fitHeight });
      processedImageBase64 = await resizeImage(
        imageBase64,
        fitWidth,
        fitHeight,
        mimeType,
        'contain' // Maintain aspect ratio, fit within dimensions
      );
    }

    // Step 2: Round target dimensions to next multiple of 64 for Runware API
    let apiWidth = roundToNextMultipleOf64(originalTargetWidth);
    let apiHeight = roundToNextMultipleOf64(originalTargetHeight);

    // Ensure minimum and maximum constraints (128-2048)
    if (apiWidth < 128) apiWidth = 128;
    if (apiHeight < 128) apiHeight = 128;
    if (apiWidth > 2048) apiWidth = 2048;
    if (apiHeight > 2048) apiHeight = 2048;

    console.log("Runware API dimensions:", { apiWidth, apiHeight });

    // Get current image dimensions after initial resize
    const { originalWidth: currentWidth, originalHeight: currentHeight } =
      getImageMetadata(processedImageBase64);

    // Calculate outpaint based on the fit dimensions (what we're sending to Runware)
    const outpaint = calculateOutpaint({
      targetWidth: apiWidth,
      targetHeight: apiHeight,
      originalWidth: currentWidth,
      originalHeight: currentHeight,
    });

    const payload = {
      taskType: "imageInference",
      model: "runware:102@1",
      positivePrompt,
      height: apiHeight,
      width: apiWidth,
      numberResults: 3,
      outputType: ["URL"],
      outputFormat: "PNG",
      checkNSFW: true,
      strength: 0.8,
      CFGScale: 7,
      steps: 20,
      scheduler: "Default",
      includeCost: true,
      seedImage: ensureDataUri(processedImageBase64, mimeType),
      outputQuality: 85,
      outpaint,
      taskUUID: v4(),
    };

    console.log("Sending payload to Runware:", {
      ...payload,
      seedImage: "[BASE64_IMAGE_DATA]",
      outpaint,
    });

    const response = await fetch(RUNWARE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify([payload]),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Runware API error:", errorText);
      return res.status(response.status).json({
        error: "Runware API request failed.",
        details: errorText,
      });
    }

    const runwareData = (await response.json()) as RunwareSuccessResponse;

    console.log("Runware API response:", runwareData);

    const rawOptions =
      runwareData.data
        ?.map((item) => item.imageURL)
        .filter(Boolean) ?? [];

    if (rawOptions.length === 0) {
      return res.status(502).json({
        error: "Runware API returned no outputs.",
      });
    }

    // Step 3: Resize each result back to original target dimensions by cropping
    const resizedOptions = await Promise.all(
      rawOptions
        .filter((url): url is string => Boolean(url))
        .map(async (optionUrl) => {
          try {
            // Fetch image from URL and convert to base64
            let imageDataUri: string;
            if (optionUrl.startsWith('http')) {
              const imageResponse = await fetch(optionUrl);
              const imageBuffer = await imageResponse.arrayBuffer();
              const uint8Array = new Uint8Array(imageBuffer);
              const buffer = Buffer.from(uint8Array);
              const base64Image = buffer.toString('base64');
              imageDataUri = `data:image/png;base64,${base64Image}`;
            } else {
              imageDataUri = optionUrl;
            }

            // Resize and crop to exact original target dimensions
            const resized = await resizeImage(
              imageDataUri,
              originalTargetWidth,
              originalTargetHeight,
              mimeType,
              'cover' // Crop to exact dimensions
            );
            return resized;
          } catch (error) {
            console.error('Error resizing option:', error);
            // Return original if resize fails
            return optionUrl;
          }
        })
    );

    res.status(200).json({
      options: resizedOptions,
      metadata: {
        originalWidth,
        originalHeight,
        targetWidth: originalTargetWidth,
        targetHeight: originalTargetHeight,
        fitWidth,
        fitHeight,
        apiWidth,
        apiHeight,
        outpaint,
      },
    });
  } catch (error) {
    console.error("Error in generate API:", error);
    res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * Calculates dimensions that fit within target while maintaining aspect ratio
 */
function calculateFitDimensions(
  originalWidth: number,
  originalHeight: number,
  targetWidth: number,
  targetHeight: number
): { fitWidth: number; fitHeight: number } {
  const aspectRatio = originalWidth / originalHeight;
  const targetAspectRatio = targetWidth / targetHeight;

  let fitWidth: number;
  let fitHeight: number;

  if (aspectRatio > targetAspectRatio) {
    // Image is wider - fit to width
    fitWidth = targetWidth;
    fitHeight = targetWidth / aspectRatio;
  } else {
    // Image is taller - fit to height
    fitHeight = targetHeight;
    fitWidth = targetHeight * aspectRatio;
  }

  // Ensure we don't exceed target dimensions (rounding might cause slight overflow)
  if (fitWidth > targetWidth) {
    fitWidth = targetWidth;
    fitHeight = targetWidth / aspectRatio;
  }
  if (fitHeight > targetHeight) {
    fitHeight = targetHeight;
    fitWidth = targetHeight * aspectRatio;
  }

  return {
    fitWidth: Math.round(fitWidth),
    fitHeight: Math.round(fitHeight),
  };
}

function ensureDataUri(base64: string, mimeType: string) {
  if (base64.startsWith("data:")) {
    return base64;
  }
  return `data:${mimeType};base64,${base64}`;
}

function calculateOutpaint({
  targetWidth,
  targetHeight,
  originalWidth,
  originalHeight,
}: {
  targetWidth: number;
  targetHeight: number;
  originalWidth: number;
  originalHeight: number;
}) {
  const widthDelta = Math.max(0, targetWidth - originalWidth);
  const heightDelta = Math.max(0, targetHeight - originalHeight);

  // Runware requires dimensions in multiples of 64 for outpainting. We'll
  // compute the number of 64px units required to cover the delta, rounding
  // up so we always provide enough space, then split units between the two
  // sides (left/right or top/bottom) as evenly as possible.
  const widthUnits = Math.ceil(widthDelta / 64);
  const leftUnits = Math.floor(widthUnits / 2);
  const rightUnits = widthUnits - leftUnits;

  const heightUnits = Math.ceil(heightDelta / 64);
  const topUnits = Math.floor(heightUnits / 2);
  const bottomUnits = heightUnits - topUnits;

  return {
    blur: 0,
    left: leftUnits * 64,
    right: rightUnits * 64,
    top: topUnits * 64,
    bottom: bottomUnits * 64,
  };
}

function getImageMetadata(base64: string) {
  const { buffer, mimeType } = decodeBase64(base64);
  const { width, height } = readDimensions(buffer, mimeType);
  return { originalWidth: width, originalHeight: height, mimeType };
}

function decodeBase64(base64: string) {
  const matches = base64.match(/^data:(.+);base64,(.+)$/);
  const mimeType = matches ? matches[1] : "image/png";
  const data = matches ? matches[2] : base64;
  const buffer = Buffer.from(data, "base64");
  return { buffer, mimeType };
}

function readDimensions(buffer: BinaryBuffer, mimeType: string) {
  if (mimeType.includes("png")) {
    return readPngDimensions(buffer);
  }
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
    return readJpegDimensions(buffer);
  }
  // Fallback: attempt to detect PNG header
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  if (isPng) {
    return readPngDimensions(buffer);
  }
  throw new Error("Unsupported image format. Only PNG and JPEG are supported.");
}

function readPngDimensions(buffer: BinaryBuffer) {
  if (buffer.length < 24) {
    throw new Error("Invalid PNG file.");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

function readJpegDimensions(buffer: BinaryBuffer) {
  let offset = 2; // Skip SOI marker
  const length = buffer.length;

  while (offset < length) {
    if (buffer[offset] !== 0xff) {
      throw new Error("Invalid JPEG format.");
    }

    const marker = buffer[offset + 1];
    // SOF0(0xC0) ... SOF3, SOF5-7, SOF9-11, SOF13-15
    if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3 ||
      marker === 0xc5 ||
      marker === 0xc6 ||
      marker === 0xc7 ||
      marker === 0xc9 ||
      marker === 0xca ||
      marker === 0xcb ||
      marker === 0xcd ||
      marker === 0xce ||
      marker === 0xcf
    ) {
      const blockLength = buffer.readUInt16BE(offset + 2);
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return { width, height };
    } else {
      const blockLength = buffer.readUInt16BE(offset + 2);
      offset += 2 + blockLength;
    }
  }

  throw new Error("Failed to read JPEG dimensions.");
}

/**
 * Rounds up to the next multiple of 64
 * Runware API requires dimensions to be multiples of 64
 */
function roundToNextMultipleOf64(value: number): number {
  return Math.ceil(value / 64) * 64;
}

/**
 * Resizes an image using sharp if available
 * @param base64 - Base64 encoded image or data URI
 * @param targetWidth - Target width
 * @param targetHeight - Target height
 * @param mimeType - MIME type of the image
 * @param fit - 'contain' to fit within dimensions, 'cover' to crop to exact dimensions
 */
async function resizeImage(
  base64: string,
  targetWidth: number,
  targetHeight: number,
  mimeType: string,
  fit: 'contain' | 'cover' = 'contain'
): Promise<string> {
  // For server-side image resizing, we'll use sharp if available
  // Install with: npm install sharp
  try {
    // @ts-ignore - sharp may not be installed
    const sharp = await import('sharp').catch(() => null);
    if (sharp && sharp.default) {
      const { buffer } = decodeBase64(base64);
      // Ensure we give `sharp` a real Node Buffer at runtime
      const bufferInstance = (typeof Buffer !== 'undefined')
        ? (Buffer.from as any)(buffer as any)
        : (buffer as any);

      const sharpInstance = (sharp.default as any)(bufferInstance);
      
      let resized;
      if (fit === 'cover') {
        // Crop to exact dimensions
        resized = await sharpInstance
          .resize(targetWidth, targetHeight, {
            fit: 'cover',
            position: 'center'
          })
          .toBuffer();
      } else {
        // Fit within dimensions (contain)
        resized = await sharpInstance
          .resize(targetWidth, targetHeight, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 }
          })
          .toBuffer();
      }
      
      return `data:${mimeType};base64,${resized.toString('base64')}`;
    }
  } catch (error) {
    console.warn('Sharp not available, using fallback resize method:', error);
  }

  // Fallback: Return original if resize library not available
  // In production, you should install 'sharp' for proper image resizing
  // Run: npm install sharp
  console.warn('Image resizing requires sharp package. Install with: npm install sharp');
  return base64;
}
