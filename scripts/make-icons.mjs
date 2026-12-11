// Builds the PWA icons in public/ from public/brand/logo.png.
// Run: node scripts/make-icons.mjs  (uses sharp, which ships with Next)
import sharp from "sharp";

const BG = "#fbf8f0";
const logo = "public/brand/logo.png";

// size, file, share of the width the logo may fill (maskable keeps the safe zone)
const icons = [
  [192, "icon-192.png", 0.8],
  [512, "icon-512.png", 0.8],
  [512, "icon-maskable-512.png", 0.56],
  [180, "apple-touch-icon.png", 0.8],
];

for (const [size, file, fill] of icons) {
  const inner = await sharp(logo)
    .resize({ width: Math.round(size * fill) })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: inner, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toFile(`public/${file}`);
  console.log("wrote public/" + file);
}
