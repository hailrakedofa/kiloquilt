# Kiloquilt

Kiloquilt is an **offline image compressor for exact upload limits**. It lets you compare JPEG and WebP quality against a specified file size before you save a copy. Use it when a job portal, support ticket, or application form says “100 KB maximum,” but you still need the picture to be readable.

![Kiloquilt's Foxglove Sound demo: a 100 KB size budget, a draggable before-and-after split, and three measured outputs.](assets/preview.jpg)

## Quick start

1. Open [Kiloquilt.html](Kiloquilt.html) here on GitHub, click **Download raw file** (the download icon), then open the saved file in your browser. No install, account, or internet connection is needed to use it.
2. The sample starts with a 2.16 MB image and a **100 KB** cap. In Chromium the balanced JPEG was **98,780 bytes at 1,224 × 731**. Move the seam on the image or use the keyboard slider. Pick **Largest frame** to compare with a lower-quality encode at original dimensions.
3. Open or drop your own still JPEG, PNG, or WebP. Enter the upload limit in decimal KB, choose an output format, and click **Find a fit**. Check the exact byte count, then **Save image** to download the selected output. Your original is unchanged.

## What you can control

- **Budget:** 1–50,000 decimal KB, with up to two decimals (1 KB = 1,000 bytes). The app measures each encoded candidate and does not enable Save for files over the cap.
- **Format:** JPEG for common photo uploads; WebP when the destination accepts it or you need transparency. JPEG fills transparent areas white; WebP retains alpha when browser encoding is available.
- **Frame vs. quality:** compare measured choices at the same display size. One option balances frame size and quality, while other available choices can favor either. The quality numbers are encoder settings, not a perceptual similarity score. Different browsers may produce different encodes and sizes.

Supports one still JPEG, PNG, or WebP at a time, up to 25 MB, 28 megapixels and 10,000 pixels per side. It preserves aspect ratio, never enlarges the image, and stops its search at a 96-pixel long edge (or the source size if it was already smaller). It does not promise a global optimum or a fit at any size. It rejects animated inputs and does not preserve original metadata or print settings; browser redraw may convert colors. Pixel data is processed in memory, never sent to a server. Reloading clears the current work.

## Build and test

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

The checked-in release is generated from `src/`. Node tests cover decimal budget boundaries, image signature and dimension checks, output selection, cancellation, and resize invariants. Detached offline browser checks cover the graphical and keyboard seam, image picker and drop, exact byte budgets, valid JPEG/WebP downloads, alpha vs. white pixel readback, and narrow layout/accessibility checks. To test another build set `KILOQUILT_HTML` to its path. Firefox, Safari and physical phones were not tested.

> Kiloquilt puts your upload limit next to a before/after proof. Open an image, choose an exact byte budget, and download the JPEG or WebP that fits without uploading your source.
