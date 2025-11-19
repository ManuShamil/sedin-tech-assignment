/* eslint-env node */

import type { NextApiRequest, NextApiResponse } from "next";
import JSZip from "jszip";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb'
    }
  }
}

// Simple UUID v4 generator
function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

type PresetPayload = {
  id: string;
  name: string;
  width: number;
  height: number;
};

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

interface RunwareResponseItem {
  taskType?: string;
  imageUUID?: string;
  taskUUID?: string;
  NSFWContent?: boolean;
  cost?: number;
  seed?: number;
  imageURL?: string;
}

interface RunwareResponse {
  data?: RunwareResponseItem[];
}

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

    const {
      imageData,
      presets,
      renamePattern = "{originalname}_{preset}.jpg",
      originalName = "image",
      customName = "",
    } = req.body ?? {};

    if (!imageData || typeof imageData !== "string") {
      return res.status(400).json({ error: "imageData is required." });
    }

    if (!Array.isArray(presets) || presets.length === 0) {
      return res.status(400).json({ error: "At least one export preset is required." });
    }

    const validPresets: PresetPayload[] = presets.filter(
      (preset: PresetPayload) =>
        preset &&
        typeof preset.width === "number" &&
        typeof preset.height === "number" &&
        preset.width > 0 &&
        preset.height > 0
    );

    if (validPresets.length === 0) {
      return res.status(400).json({ error: "No valid presets supplied." });
    }

    // Get image as base64 data URI
    let imageBase64 = imageData;
    if (imageData.startsWith("http")) {
      // Fetch image from URL and convert to base64
      const imageResponse = await fetch(imageData);
      const imageBuffer = await imageResponse.arrayBuffer();
      const uint8Array = new Uint8Array(imageBuffer);
      const buffer = Buffer.from(uint8Array);
      const base64Image = buffer.toString('base64');
      imageBase64 = `data:image/png;base64,${base64Image}`;
    }

    const mimeType = getMimeTypeFromData(imageBase64);
    const zip = new JSZip();

    // Step 1: Prepare all payloads for all presets
    interface PresetPayloadWithData {
      preset: PresetPayload;
      payload: any;
      taskUUID: string;
    }

    const payloadsWithData: PresetPayloadWithData[] = [];

    for (const preset of validPresets) {
      try {
        console.log(`Preparing preset: ${preset.name} (${preset.width}x${preset.height})`);

        // Get image dimensions
        const { originalWidth, originalHeight } = getImageMetadata(imageBase64);

        // Resize image to fit within preset dimensions while maintaining aspect ratio
        const { fitWidth, fitHeight } = calculateFitDimensions(
          originalWidth,
          originalHeight,
          preset.width,
          preset.height
        );

        let processedImageBase64 = imageBase64;
        if (fitWidth !== originalWidth || fitHeight !== originalHeight) {
          processedImageBase64 = await resizeImage(
            imageBase64,
            fitWidth,
            fitHeight,
            mimeType,
            'contain' // Maintain aspect ratio, fit within dimensions
          );
        }

        // Round preset dimensions to next multiple of 64 for Runware API
        let apiWidth = roundToNextMultipleOf64(preset.width);
        let apiHeight = roundToNextMultipleOf64(preset.height);

        // Ensure minimum and maximum constraints (128-2048)
        if (apiWidth < 128) apiWidth = 128;
        if (apiHeight < 128) apiHeight = 128;
        if (apiWidth > 2048) apiWidth = 2048;
        if (apiHeight > 2048) apiHeight = 2048;

        // Get current image dimensions after initial resize
        const { originalWidth: currentWidth, originalHeight: currentHeight } =
          getImageMetadata(processedImageBase64);

        // Calculate outpaint
        const outpaint = calculateOutpaint({
          targetWidth: apiWidth,
          targetHeight: apiHeight,
          originalWidth: currentWidth,
          originalHeight: currentHeight,
        });

        const taskUUID = generateUUID();
        const payload = {
          taskType: "imageInference",
          model: "runware:102@1",
          positivePrompt: "Fill",
          height: apiHeight,
          width: apiWidth,
          numberResults: 1,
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
          taskUUID,
        };

        payloadsWithData.push({ preset, payload, taskUUID });
      } catch (error) {
        console.error(`Error preparing preset ${preset.name}:`, error);
        // Continue with other presets even if one fails
      }
    }

    if (payloadsWithData.length === 0) {
      return res.status(400).json({ error: "Failed to prepare any presets." });
    }

    // Step 2: Send all payloads in a single API call
    console.log(`Sending ${payloadsWithData.length} requests to Runware API in parallel`);
    const allPayloads = payloadsWithData.map(p => p.payload);

    const response = await fetch(RUNWARE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(allPayloads),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Runware API error:", errorText);
      return res.status(response.status).json({
        error: "Runware API request failed.",
        details: errorText,
      });
    }

    const runwareResponse = (await response.json()) as RunwareResponse;
    const runwareData = runwareResponse.data ?? [];
    console.log(`Received ${runwareData.length} responses from Runware API`);

    if (runwareData.length !== payloadsWithData.length) {
      console.warn(`Expected ${payloadsWithData.length} responses but got ${runwareData.length}`);
    }

    // Step 3: Process all results and add to ZIP
    const results = await Promise.all(
      payloadsWithData.map(async ({ preset, taskUUID }, index) => {
        try {
          const responseItem = runwareData[index];
          if (!responseItem) {
            console.error(`No response item returned for preset ${preset.name}`);
            return null;
          }

          const imageUrl = responseItem.imageURL;
          if (!imageUrl) {
            console.error(`No image URL returned for preset ${preset.name}`);
            return null;
          }

          // Fetch result and resize to exact preset dimensions
          let finalImageBuffer: BinaryBuffer;
          if (imageUrl.startsWith('http')) {
            const imageResponse = await fetch(imageUrl);
            const imageBuffer = await imageResponse.arrayBuffer();
            const uint8Array = new Uint8Array(imageBuffer);
            const buffer = Buffer.from(uint8Array);
            const base64Image = buffer.toString('base64');
            const dataUri = `data:image/png;base64,${base64Image}`;

            // Resize and crop to exact preset dimensions
            const resizedDataUri = await resizeImage(
              dataUri,
              preset.width,
              preset.height,
              mimeType,
              'cover' // Crop to exact dimensions
            );

            // Convert back to buffer for ZIP
            const { buffer: resizedBuffer } = decodeBase64(resizedDataUri);
            finalImageBuffer = Buffer.from(resizedBuffer as any);
          } else {
            // Already a data URI
            const resizedDataUri = await resizeImage(
              imageUrl,
              preset.width,
              preset.height,
              mimeType,
              'cover'
            );
            const { buffer: resizedBuffer } = decodeBase64(resizedDataUri);
            finalImageBuffer = Buffer.from(resizedBuffer as any);
          }

          // Apply rename pattern
          const fileName = applyRenamePattern(renamePattern, {
            originalName,
            presetName: preset.name ?? preset.id ?? "preset",
            presetId: preset.id ?? preset.name ?? "preset",
            sizeLabel: `${preset.width}x${preset.height}`,
            customName,
          });

          return { fileName, buffer: finalImageBuffer };
        } catch (error) {
          console.error(`Error processing result for preset ${preset.name}:`, error);
          return null;
        }
      })
    );

    // Step 4: Add all successful results to ZIP
    for (const result of results) {
      if (result) {
        zip.file(result.fileName, result.buffer);
        console.log(`Added ${result.fileName} to ZIP`);
      }
    }

    const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="exported-images.zip"');
    res.send(zipBuffer);
  } catch (error) {
    console.error("Error in export API:", error);
    res.status(500).json({ error: "Internal server error" });
  }
}

function getMimeTypeFromData(data: string) {
  const matches = data.match(/^data:(.+);base64,/);
  return matches ? matches[1] : "image/png";
}

function ensureDataUri(base64: string, mimeType: string) {
  if (base64.startsWith("data:")) {
    return base64;
  }
  return `data:${mimeType};base64,${base64}`;
}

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

  // Ensure we don't exceed target dimensions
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

  // Runware requires dimensions in multiples of 64 for outpainting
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

function roundToNextMultipleOf64(value: number): number {
  return Math.ceil(value / 64) * 64;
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

async function resizeImage(
  base64: string,
  targetWidth: number,
  targetHeight: number,
  mimeType: string,
  fit: 'contain' | 'cover' = 'contain'
): Promise<string> {
  try {
    // @ts-ignore - sharp may not be installed
    const sharp = await import('sharp').catch(() => null);
    if (sharp && sharp.default) {
      const { buffer } = decodeBase64(base64);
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

  console.warn('Image resizing requires sharp package. Install with: npm install sharp');
  return base64;
}

function applyRenamePattern(
  pattern: string,
  params: {
    originalName: string;
    presetName: string;
    presetId: string;
    sizeLabel: string;
    customName?: string;
  }
) {
  const { baseName, extension } = splitName(params.originalName);
  const safePreset = sanitize(params.presetId || params.presetName);
  const safePresetName = sanitize(params.presetName);
  const safeSize = sanitize(params.sizeLabel);
  const safeCustom = sanitize(params.customName || "");

  const tokens: Record<string, string> = {
    "{originalname}": baseName,
    "{preset}": safePreset,
    "{presetname}": safePresetName,
    "{size}": safeSize,
    "{customname}": safeCustom || baseName,
  };

  let fileName = pattern || "{originalname}_{preset}.jpg";
  for (const [token, value] of Object.entries(tokens)) {
    fileName = fileName.replace(new RegExp(token, "gi"), value);
  }

  fileName = fileName.replace(/[/\\?%*:|"<>]/g, "-");

  if (!/\.(jpg|jpeg|png|webp)$/i.test(fileName)) {
    fileName += extension || ".jpg";
  }

  return fileName;
}

function splitName(name: string) {
  const trimmed = name?.trim() || "image";
  const dotIndex = trimmed.lastIndexOf(".");
  if (dotIndex === -1) {
    return { baseName: trimmed, extension: ".jpg" };
  }
  return {
    baseName: trimmed.slice(0, dotIndex),
    extension: trimmed.slice(dotIndex) || ".jpg",
  };
}

function sanitize(value?: string) {
  if (!value) return "";
  return value.replace(/[^a-zA-Z0-9-_]/g, "-");
}
