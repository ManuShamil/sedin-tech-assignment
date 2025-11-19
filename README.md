# ComfyUI Workflow - Image Generative Fill & Bulk Export

A modern web application built with Next.js that enables users to upload images, generate generative fill variations using Runware API, and export them in bulk to various social media preset sizes.

## Features

- 🖼️ **Image Upload**: Drag-and-drop or click to upload images (JPEG/PNG)
- 🎨 **Generative Fill**: Generate 3 AI-powered variations of your image with custom dimensions
- 📐 **Custom Sizes**: Set custom width and height or choose from preset social media sizes
- 🎯 **Option Selection**: View and select your favorite generated variation
- 📦 **Bulk Export**: Export selected images to multiple preset sizes simultaneously
- 🏷️ **Rename Patterns**: Customize file naming with pattern tokens
- 📥 **ZIP Download**: Download all exported images as a single ZIP file
- 🌙 **Dark Theme**: Beautiful dark UI with smooth animations and glass morphism effects

## Tech Stack

- **Framework**: Next.js 16.0.3 (Pages Router)
- **UI Library**: React 19.2.0
- **Styling**: Tailwind CSS 4
- **Image Processing**: Sharp
- **ZIP Generation**: JSZip
- **API Integration**: Runware API

## Prerequisites

- Node.js 18+ and npm/pnpm/yarn
- Runware API key

## Getting Started

### 1. Clone the Repository

```bash
git clone <repository-url>
cd sedin-tech-assignment
```

### 2. Install Dependencies

```bash
npm install
# or
pnpm install
# or
yarn install
```

### 3. Environment Variables

The `.env.local` file is already present in the root directory. Update it with your Runware API credentials:

```env
RUNWARE_API_KEY=your_runware_api_key_here
RUNWARE_API_URL=https://api.runware.ai/v1/tasks
```

**Where to get the environment variables:**

1. **RUNWARE_API_KEY**: 
   - Sign up for an account at [Runware](https://runware.ai)
   - Navigate to your account settings or API section
   - Generate or copy your API key
   - The API key is required for all Runware API requests

2. **RUNWARE_API_URL** (Optional):
   - Defaults to `https://api.runware.ai/v1/tasks` if not provided
   - Only set this if you need to use a different Runware API endpoint

### 4. Run the Development Server

```bash
npm run dev
# or
pnpm dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Build for Production

```bash
npm run build
npm start
```

## Project Structure

```
sedin-tech-assignment/
├── src/
│   ├── pages/
│   │   ├── index.tsx          # Main frontend component with multi-step workflow
│   │   └── api/
│   │       ├── generate.ts     # API route for generating image variations
│   │       └── export.ts       # API route for bulk export to preset sizes
│   └── styles/
│       └── globals.css          # Global styles and animations
├── public/                     # Static assets
├── .env.local                  # Environment variables (create this)
└── package.json
```

## Workflow

1. **Upload**: Upload an image (JPEG or PNG)
2. **Set Size**: Choose custom dimensions or select a preset size
3. **Generate**: Generate 3 AI-powered variations using Runware API
4. **Select**: Choose your favorite variation
5. **Export**: Select multiple preset sizes for bulk export
6. **Download**: Download all exported images as a ZIP file

## API Routes

### `/api/generate`

Generates 3 generative fill variations of the uploaded image.

**Request:**
```json
{
  "imageBase64": "data:image/jpeg;base64,...",
  "width": 1920,
  "height": 1080,
  "positivePrompt": "Fill"
}
```

**Response:**
```json
{
  "options": ["data:image/png;base64,...", ...]
}
```

### `/api/export`

Exports the original image to multiple preset sizes and returns a ZIP file.

**Request:**
```json
{
  "imageData": "data:image/jpeg;base64,...",
  "presets": [
    { "id": "instagram-post", "name": "Instagram Post", "width": 1080, "height": 1080 }
  ],
  "renamePattern": "{originalname}_{preset}.jpg",
  "originalName": "image.jpg",
  "customName": "my-custom-name"
}
```

**Response:** ZIP file download

## Rename Pattern Tokens

- `{originalname}` - Original filename without extension
- `{preset}` - Preset ID (sanitized)
- `{presetname}` - Preset name (sanitized)
- `{size}` - Size label (e.g., "1080x1080")
- `{customname}` - Custom name provided by user

Example: `{originalname}_{preset}_{size}.jpg` → `image_instagram-post_1080x1080.jpg`

## Image Processing

The application uses advanced image processing techniques:

- **Aspect Ratio Preservation**: Images are resized while maintaining aspect ratio
- **Smart Cropping**: Images are cropped to exact dimensions when needed
- **API Constraints**: Handles Runware API requirements (dimensions must be multiples of 64)
- **Batch Processing**: Multiple exports are processed in parallel for speed

## License

This project is private and proprietary.

## Support

For issues related to:
- **Runware API**: Contact [Runware Support](https://runware.ai/support)
- **Project Issues**: Open an issue in the repository
