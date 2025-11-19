/**
 * API Types and Documentation
 * 
 * This file documents the expected API structure for backend integration.
 * Replace the mock implementations in the API routes with actual Runware API calls.
 */

export interface GenerateRequest {
  image: File;
  width: number;
  height: number;
}

export interface GenerateResponse {
  options: string[]; // Array of 3 image URLs or base64 data URIs
  message?: string;
}

export interface FinalizeRequest {
  optionIndex: number;
  width: number;
  height: number;
}

export interface FinalizeResponse {
  success: boolean;
  message?: string;
}

export interface ExportRequest {
  optionIndex: number;
  presets: string[]; // Array of preset IDs (e.g., ["facebook-cover", "instagram-post"])
  renamePattern: string; // e.g., "{originalname}_{preset}.jpg"
}

export interface ExportPreset {
  id: string;
  name: string;
  width: number;
  height: number;
}

/**
 * Export Presets Configuration
 * These match the presets available in the UI
 */
export const EXPORT_PRESETS: ExportPreset[] = [
  { id: "facebook-cover", name: "Facebook Cover", width: 820, height: 312 },
  { id: "facebook-profile", name: "Facebook Profile", width: 170, height: 170 },
  { id: "instagram-post", name: "Instagram Post", width: 1080, height: 1080 },
  { id: "instagram-story", name: "Instagram Story", width: 1080, height: 1920 },
  { id: "youtube-thumbnail", name: "YouTube Thumbnail", width: 1280, height: 720 },
  { id: "twitter-header", name: "Twitter Header", width: 1500, height: 500 },
  { id: "linkedin-banner", name: "LinkedIn Banner", width: 1584, height: 396 },
  { id: "pinterest-pin", name: "Pinterest Pin", width: 1000, height: 1500 },
  { id: "generic-1920x1080", name: "Generic 1920×1080", width: 1920, height: 1080 },
  { id: "generic-1080x1920", name: "Generic 1080×1920", width: 1080, height: 1920 },
];

/**
 * Rename Pattern Variables
 * Available variables for custom naming:
 * - {originalname}: Original uploaded file name (without extension)
 * - {preset}: Preset name (e.g., "facebook-cover")
 * - {size}: Dimensions (e.g., "820x312")
 * - {customname}: Custom name if provided
 */

