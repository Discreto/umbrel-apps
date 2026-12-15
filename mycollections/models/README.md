# Models

`u2netp.onnx` — U²-Net-p salient object segmentation, used by "Enhance photo" to cut the item out of its photo
(server/src/photos/cutout.ts).

- Source: https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx (the model rembg uses)
- Original model: U²-Net by Xuebin Qin et al., https://github.com/xuebinqin/U-2-Net, Apache License 2.0
- Size: 4,574,861 bytes
- SHA-256: `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` (MD5 `8e83ca70e441ab06c318d82300c84806`,
  the value rembg itself checks)

The app refuses to load the file when its SHA-256 differs (A08-1).
