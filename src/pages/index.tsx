import { useState, useCallback, useEffect } from "react";
import { Geist, Geist_Mono } from "next/font/google";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

type Step = "upload" | "size" | "generate" | "select" | "export" | "download";

interface ExportPreset {
  id: string;
  name: string;
  width: number;
  height: number;
}

const EXPORT_PRESETS: ExportPreset[] = [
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

export default function Home() {
  const [currentStep, setCurrentStep] = useState<Step>("upload");
  const [uploadedImage, setUploadedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [customWidth, setCustomWidth] = useState<number>(1920);
  const [customHeight, setCustomHeight] = useState<number>(1080);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedOptions, setGeneratedOptions] = useState<string[]>([]);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [selectedExportPresets, setSelectedExportPresets] = useState<Set<string>>(new Set());
  const [renamePattern, setRenamePattern] = useState<string>("{originalname}_{preset}.jpg");
  const [customName, setCustomName] = useState<string>("");
  const [isExporting, setIsExporting] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [originalFileName, setOriginalFileName] = useState<string>("image");
  const [originalImageData, setOriginalImageData] = useState<string | null>(null);
  const [selectedImageData, setSelectedImageData] = useState<string | null>(null);

  // Animation state for step transitions
  const [stepKey, setStepKey] = useState(0);

  useEffect(() => {
    setStepKey((prev) => prev + 1);
  }, [currentStep]);

  const handleImageUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && (file.type === "image/jpeg" || file.type === "image/png")) {
      setUploadedImage(file);
      setOriginalFileName(file.name);
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setImagePreview(result);
        setOriginalImageData(result); // Store original image data
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && (file.type === "image/jpeg" || file.type === "image/png")) {
      setUploadedImage(file);
      setOriginalFileName(file.name);
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setImagePreview(result);
        setOriginalImageData(result); // Store original image data
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleSizePreset = (preset: ExportPreset) => {
    setCustomWidth(preset.width);
    setCustomHeight(preset.height);
    setSelectedPreset(preset.id);
  };

  const handleGenerate = async () => {
    if (!uploadedImage) return;
    
    setIsGenerating(true);
    try {
      // Convert image to base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result);
        };
        reader.onerror = reject;
        reader.readAsDataURL(uploadedImage!);
      });

      const response = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          imageBase64: base64,
          width: customWidth,
          height: customHeight,
          positivePrompt: "Fill",
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to generate options");
      }

      const data = await response.json();
      setGeneratedOptions(data.options || []);
      setSelectedOption(null);
      setSelectedImageData(null);
      setSelectedExportPresets(new Set());
      setCurrentStep("select");
    } catch (error) {
      console.error("Error generating options:", error);
      alert(`Failed to generate options: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectOption = async (index: number) => {
    const optionData = generatedOptions[index];
    if (!optionData) {
      alert("Selected option data is unavailable. Please regenerate.");
      return;
    }

    setSelectedOption(index);
    setSelectedImageData(optionData);
    setCurrentStep("export");
  };

  const handleExport = async () => {
    if (selectedExportPresets.size === 0) {
      alert("Please select at least one export size.");
      return;
    }

    if (!originalImageData) {
      alert("Original image data is missing. Please upload an image again.");
      return;
    }

    const presetsPayload = Array.from(selectedExportPresets)
      .map((presetId) => EXPORT_PRESETS.find((preset) => preset.id === presetId))
      .filter((preset): preset is ExportPreset => Boolean(preset));

    if (presetsPayload.length === 0) {
      alert("No valid presets selected.");
      return;
    }

    setIsExporting(true);
    try {
      const response = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageData: originalImageData, // Use original uploaded image, not selected option
          presets: presetsPayload,
          renamePattern,
          originalName: originalFileName,
          customName: customName.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to export");
      }

      // Handle ZIP file response
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      setDownloadUrl(url);
      setCurrentStep("download");
    } catch (error) {
      console.error("Error exporting:", error);
      alert("Failed to export. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownload = () => {
    if (downloadUrl) {
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = "exported-images.zip";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const toggleExportPreset = (presetId: string) => {
    const newSet = new Set(selectedExportPresets);
    if (newSet.has(presetId)) {
      newSet.delete(presetId);
    } else {
      newSet.add(presetId);
    }
    setSelectedExportPresets(newSet);
  };

  const reset = () => {
    setCurrentStep("upload");
    setUploadedImage(null);
    setImagePreview(null);
    setOriginalImageData(null);
    setGeneratedOptions([]);
    setSelectedOption(null);
    setSelectedImageData(null);
    setSelectedExportPresets(new Set());
    setDownloadUrl(null);
    setCustomName("");
    setOriginalFileName("image");
  };

  const stepNames = ["upload", "size", "generate", "select", "export", "download"];
  const currentStepIndex = stepNames.indexOf(currentStep);

  const goToPreviousStep = () => {
    if (currentStepIndex > 0) {
      setCurrentStep(stepNames[currentStepIndex - 1] as Step);
    }
  };

  return (
    <div className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 relative overflow-hidden`}>
      {/* Animated background elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl animate-pulse-slow"></div>
        <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-purple-500/10 rounded-full blur-3xl animate-pulse-slow" style={{ animationDelay: '1s' }}></div>
      </div>

      <div className="container mx-auto px-4 py-8 max-w-6xl relative z-10">
        <header className="mb-12 flex flex-col items-center gap-4 text-center animate-fadeIn">
          <div className="w-full flex justify-between items-center">
            <div className="flex-1 flex justify-start">
              {currentStep !== "upload" && (
                <button
                  onClick={goToPreviousStep}
                  className="inline-flex items-center gap-2 bg-slate-800 text-slate-200 px-4 py-2 rounded-full border border-slate-700 hover:bg-slate-700 transition-all duration-300 hover:scale-105 active:scale-95"
                >
                  <span className="text-xl">←</span>
                  Back
                </button>
              )}
            </div>
            <div className="flex-1">
              <h1 className="text-5xl font-bold mb-3 bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent animate-pulse-slow">
                ComfyUI Image Processor
              </h1>
              <p className="text-slate-400 text-lg">Resize + Generative Fill + Bulk Export</p>
            </div>
            <div className="flex-1" />
          </div>
        </header>

        {/* Progress Steps */}
        <div className="mb-12 animate-fadeIn">
          <div className="flex items-center justify-center space-x-2 md:space-x-4">
            {stepNames.map((step, index) => {
              const isActive = index <= currentStepIndex;
              const isCurrent = index === currentStepIndex;
              return (
                <div key={step} className="flex items-center">
                  <div
                    className={`relative w-12 h-12 rounded-full flex items-center justify-center font-semibold text-sm transition-all duration-500 ${
                      isActive
                        ? isCurrent
                          ? "bg-gradient-to-r from-blue-500 to-purple-500 text-white shadow-lg shadow-blue-500/50 scale-110"
                          : "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-md"
                        : "bg-slate-800 text-slate-500 border-2 border-slate-700"
                    }`}
                  >
                    {index + 1}
                    {isCurrent && (
                      <span className="absolute -top-1 -right-1 w-3 h-3 bg-green-400 rounded-full animate-pulse"></span>
                    )}
                  </div>
                  {index < 5 && (
                    <div
                      className={`h-1 w-12 md:w-16 transition-all duration-500 ${
                        isActive
                          ? "bg-gradient-to-r from-blue-500 to-purple-500"
                          : "bg-slate-800"
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 1: Upload */}
        {currentStep === "upload" && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 animate-fadeIn">
            <h2 className="text-3xl font-semibold mb-8 text-white">Upload Image</h2>
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              className={`border-2 border-dashed rounded-xl p-12 text-center transition-all duration-300 cursor-pointer ${
                isDragging
                  ? "border-blue-500 bg-blue-500/10 scale-105 shadow-lg shadow-blue-500/50"
                  : "border-slate-700 hover:border-blue-500/50 hover:bg-slate-800/50"
              }`}
            >
              <input
                type="file"
                accept="image/jpeg,image/png"
                onChange={handleImageUpload}
                className="hidden"
                id="image-upload"
              />
              <label htmlFor="image-upload" className="cursor-pointer">
                {imagePreview ? (
                  <div className="space-y-4 animate-fadeIn">
                    <div className="relative inline-block">
                      <img
                        src={imagePreview}
                        alt="Preview"
                        className="max-h-64 mx-auto rounded-xl shadow-2xl ring-2 ring-blue-500/50"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent rounded-xl"></div>
                    </div>
                    <p className="text-slate-300 font-medium">{uploadedImage?.name}</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="text-7xl mb-4 animate-bounce">📷</div>
                    <p className="text-xl text-slate-300 font-medium">
                      Drag and drop an image here, or click to select
                    </p>
                    <p className="text-sm text-slate-500">JPEG or PNG only</p>
                  </div>
                )}
              </label>
            </div>
            {imagePreview && (
              <button
                onClick={() => setCurrentStep("size")}
                className="mt-8 w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white py-4 rounded-xl font-semibold hover:from-blue-500 hover:to-purple-500 transition-all duration-300 shadow-lg shadow-blue-500/50 hover:shadow-xl hover:shadow-blue-500/70 hover:scale-105 active:scale-95"
              >
                Continue →
              </button>
            )}
          </div>
        )}

        {/* Step 2: Size Selection */}
        {currentStep === "size" && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 animate-fadeIn">
            <h2 className="text-3xl font-semibold mb-8 text-white">Set Output Size</h2>
            
            <div className="grid md:grid-cols-2 gap-8">
              <div className="animate-slideIn">
                <h3 className="text-lg font-medium mb-4 text-slate-300">Custom Size</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-2">
                      Width
                    </label>
                    <input
                      type="number"
                      value={customWidth}
                      onChange={(e) => setCustomWidth(parseInt(e.target.value) || 0)}
                      className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-300 hover:border-slate-600"
                      min="1"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-2">
                      Height
                    </label>
                    <input
                      type="number"
                      value={customHeight}
                      onChange={(e) => setCustomHeight(parseInt(e.target.value) || 0)}
                      className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-300 hover:border-slate-600"
                      min="1"
                    />
                  </div>
                </div>
              </div>

              <div className="animate-slideIn" style={{ animationDelay: '0.1s' }}>
                <h3 className="text-lg font-medium mb-4 text-slate-300">Quick Presets</h3>
                <div className="grid grid-cols-2 gap-3 max-h-96 overflow-y-auto custom-scrollbar">
                  {EXPORT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => handleSizePreset(preset)}
                      className={`p-4 text-left rounded-lg border-2 transition-all duration-300 hover:scale-105 ${
                        selectedPreset === preset.id
                          ? "border-blue-500 bg-gradient-to-r from-blue-500/20 to-purple-500/20 shadow-lg shadow-blue-500/50"
                          : "border-slate-700 bg-slate-800/50 hover:border-slate-600 hover:bg-slate-800"
                      }`}
                    >
                      <div className="font-medium text-sm text-white">{preset.name}</div>
                      <div className="text-xs text-slate-400 mt-1">{preset.width}×{preset.height}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-8 flex gap-4">
              <button
                onClick={() => setCurrentStep("upload")}
                className="flex-1 bg-slate-800 text-slate-300 py-4 rounded-xl font-semibold hover:bg-slate-700 transition-all duration-300 hover:scale-105 active:scale-95 border border-slate-700"
              >
                ← Back
              </button>
              <button
                onClick={() => setCurrentStep("generate")}
                className="flex-1 bg-gradient-to-r from-blue-600 to-purple-600 text-white py-4 rounded-xl font-semibold hover:from-blue-500 hover:to-purple-500 transition-all duration-300 shadow-lg shadow-blue-500/50 hover:shadow-xl hover:scale-105 active:scale-95"
              >
                Continue →
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Generate */}
        {currentStep === "generate" && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 animate-fadeIn text-center">
            <h2 className="text-3xl font-semibold mb-8 text-white">Generate Variations</h2>
            <div className="py-12">
              {isGenerating && (
                <>
                  <div className="mb-6">
                    <div className="inline-block w-16 h-16 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-6"></div>
                  </div>
                  <p className="text-xl text-slate-300 mb-4 font-medium">
                    Generating 3 generative fill variations...
                  </p>
                </>
              )}
              <p className="text-sm text-slate-500 mb-8">
                Size: {customWidth} × {customHeight}
              </p>
              <button
                onClick={handleGenerate}
                disabled={isGenerating}
                className="bg-gradient-to-r from-blue-600 to-purple-600 text-white px-10 py-4 rounded-xl font-semibold hover:from-blue-500 hover:to-purple-500 transition-all duration-300 shadow-lg shadow-blue-500/50 hover:shadow-xl hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                {isGenerating ? (
                  <span className="flex items-center gap-2">
                    <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    Generating...
                  </span>
                ) : (
                  "Generate Options"
                )}
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Select Option */}
        {currentStep === "select" && generatedOptions.length > 0 && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 animate-fadeIn">
            <h2 className="text-3xl font-semibold mb-8 text-white">Select Your Favorite</h2>
            <div className="grid md:grid-cols-3 gap-6">
              {generatedOptions.map((option, index) => (
                <div
                  key={index}
                  onClick={() => handleSelectOption(index)}
                  className={`group cursor-pointer rounded-xl overflow-hidden border-4 transition-all duration-500 hover:scale-105 ${
                    selectedOption === index
                      ? "border-blue-500 shadow-2xl shadow-blue-500/50 scale-105"
                      : "border-slate-700 hover:border-slate-600"
                  }`}
                >
                  <div className="relative">
                    <img
                      src={option}
                      alt={`Option ${index + 1}`}
                      className="w-full h-64 object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                    {selectedOption === index && (
                      <div className="absolute top-2 right-2 w-8 h-8 bg-green-500 rounded-full flex items-center justify-center animate-pulse">
                        <span className="text-white text-lg">✓</span>
                      </div>
                    )}
                  </div>
                  <div className="p-4 bg-slate-800/50 text-center border-t border-slate-700">
                    <div className="font-medium text-white">Option {index + 1}</div>
                    {selectedOption === index && (
                      <div className="text-sm text-green-400 mt-1 animate-pulse">Selected</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {selectedOption !== null && (
              <div className="mt-8 text-center animate-fadeIn">
                <div className="inline-flex items-center gap-2 text-slate-300">
                  <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                  <p>Generating high-resolution final image...</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 5: Export Selection */}
        {currentStep === "export" && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 animate-fadeIn">
            <h2 className="text-3xl font-semibold mb-8 text-white">Select Export Sizes</h2>
            
            <div className="mb-8">
              <label className="block text-sm font-medium text-slate-400 mb-3">
                Rename Pattern (optional)
              </label>
              <input
                type="text"
                value={renamePattern}
                onChange={(e) => setRenamePattern(e.target.value)}
                placeholder="{originalname}_{preset}.jpg"
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-300 hover:border-slate-600"
              />
              <p className="text-xs text-slate-500 mt-2">
                Available variables: {"{originalname}"}, {"{preset}"}, {"{size}"}, {"{customname}"}
              </p>
            </div>

            <div className="mb-8">
              <label className="block text-sm font-medium text-slate-400 mb-3">
                Custom Name (optional)
              </label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="CampaignName"
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all duration-300 hover:border-slate-600"
              />
              <p className="text-xs text-slate-500 mt-2">
                Use {"{customname}"} in the pattern to insert this value.
          </p>
        </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto custom-scrollbar mb-8">
              {EXPORT_PRESETS.map((preset) => (
                <label
                  key={preset.id}
                  className={`flex items-center p-4 rounded-lg border-2 cursor-pointer transition-all duration-300 hover:scale-105 ${
                    selectedExportPresets.has(preset.id)
                      ? "border-blue-500 bg-gradient-to-r from-blue-500/20 to-purple-500/20 shadow-lg shadow-blue-500/50"
                      : "border-slate-700 bg-slate-800/50 hover:border-slate-600 hover:bg-slate-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedExportPresets.has(preset.id)}
                    onChange={() => toggleExportPreset(preset.id)}
                    className="mr-3 w-5 h-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                  />
                  <div>
                    <div className="font-medium text-white">{preset.name}</div>
                    <div className="text-sm text-slate-400">{preset.width}×{preset.height}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex gap-4">
              <button
                onClick={() => setCurrentStep("select")}
                className="flex-1 bg-slate-800 text-slate-300 py-4 rounded-xl font-semibold hover:bg-slate-700 transition-all duration-300 hover:scale-105 active:scale-95 border border-slate-700"
              >
                ← Back
              </button>
              <button
                onClick={handleExport}
                disabled={isExporting || selectedExportPresets.size === 0}
                className="flex-1 bg-gradient-to-r from-blue-600 to-purple-600 text-white py-4 rounded-xl font-semibold hover:from-blue-500 hover:to-purple-500 transition-all duration-300 shadow-lg shadow-blue-500/50 hover:shadow-xl hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                {isExporting ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    Exporting...
                  </span>
                ) : (
                  "Export & Download ZIP"
                )}
              </button>
            </div>
          </div>
        )}

        {/* Step 6: Download */}
        {currentStep === "download" && (
          <div key={stepKey} className="glass rounded-2xl shadow-2xl p-8 md:p-12 text-center animate-fadeIn">
            <div className="mb-6">
              <div className="inline-block w-20 h-20 bg-gradient-to-r from-green-500 to-emerald-500 rounded-full flex items-center justify-center text-4xl mb-6 animate-bounce">
                ✓
              </div>
            </div>
            <h2 className="text-3xl font-semibold mb-4 text-white">Export Complete!</h2>
            <p className="text-lg text-slate-300 mb-10">
              Your images have been exported and packaged into a ZIP file.
            </p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={handleDownload}
                className="bg-gradient-to-r from-green-600 to-emerald-600 text-white px-10 py-4 rounded-xl font-semibold hover:from-green-500 hover:to-emerald-500 transition-all duration-300 shadow-lg shadow-green-500/50 hover:shadow-xl hover:scale-105 active:scale-95"
              >
                Download ZIP
              </button>
              <button
                onClick={reset}
                className="bg-slate-800 text-slate-300 px-10 py-4 rounded-xl font-semibold hover:bg-slate-700 transition-all duration-300 hover:scale-105 active:scale-95 border border-slate-700"
              >
                Start Over
              </button>
            </div>
          </div>
        )}
        </div>

      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(15, 23, 42, 0.5);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(59, 130, 246, 0.5);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(59, 130, 246, 0.7);
        }
      `}</style>
    </div>
  );
}
