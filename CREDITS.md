# Credits and third-party content

## Corpus photographs: not covered by the MIT licence

The default image corpus is listed in [`public/images.json`](public/images.json)
(3,137 entries). The images themselves are not in this repository: the app loads
them at run time from `https://cr0p.1ink.us/video/`.

**The MIT licence in [LICENSE](LICENSE) covers the code only. It grants no rights
to these photographs.** Copyright stays with their photographers. Several images
carry a photographer's copyright mark, and that mark is their attribution: do
not crop or remove it. The file names and labels give the place and date of each
photograph, as the photographers published them.

Forking or redistributing Chromashift does not license the corpus. Point
`images.json` at images you have the rights to.

A photographer who wants an image credited differently or removed can open an
issue on this repository; it will be removed from `images.json` and from the
image host.

## Runtime services and models (not bundled)

| What | Loaded from | Used by |
|---|---|---|
| Corpus photographs | `cr0p.1ink.us` | the default library |
| Real-ESRGAN / Real-CUGAN TF.js models | `js.1ink.us` (`VITE_UPSCALER_BASE`) | Upscale panel, on demand |
| waifu2x swin_unet ONNX models ([nunif](https://github.com/nagadomi/nunif)) | `test.1ink.us/nunif` (`VITE_NUNIF_BASE`) | Upscale panel, on demand |
| ONNX Runtime Web runtime files | `cdn.jsdelivr.net` (pinned to the bundled `onnxruntime-web` version) | waifu2x worker, on demand |

The npm dependencies and their licences are listed in `package-lock.json`.
