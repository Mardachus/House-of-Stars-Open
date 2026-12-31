# Third-party code in this House

Everything here is someone else's open-source work, copied in so the House runs with no server and no build step. Each folder keeps its own licence files. The House itself is AGPL-3.0-or-later (see `LICENSE` at the top); every piece below can be combined with it.

- `three/`: three.js r170 and its OrbitControls, by the three.js authors. MIT (`three/LICENSE.txt`). Used by the Studio's 3D view.
- `transformers/`: Transformers.js 3.8.1 by Hugging Face, Apache-2.0 (`LICENSE-transformers.txt`), and ONNX Runtime Web 1.22.0-dev by Microsoft, MIT (`LICENSE-onnxruntime.txt`). Copied unchanged from npm except for the removed source-map comment. Calls use it to run the voice, and Whisper if you choose it, on your own device.
- `kokoro/kokoro.js`: kokoro-js 1.2.1 by hexgrad and Xenova, Apache-2.0 (`LICENSE-kokoro-js.txt`). Changed only so it loads in a plain browser: its two imports point at `../transformers/transformers.min.js` and `./phonemizer.js`, the Node-only file reading is removed, and its voice cache is exported so a mixed voice can be put in it.
- `kokoro/phonemizer.js`: phonemizer 1.2.1 by Xenova (Apache-2.0 for its own code, `LICENSE-phonemizer.txt`). Inside it is eSpeak NG compiled to WebAssembly, which is **GPL-3.0-or-later** (`LICENSE-espeak-ng-GPL-3.0.txt`). Its source is at https://github.com/espeak-ng/espeak-ng, and the build that wraps it is at https://github.com/xenova/phonemizer.js. It turns written words into the sounds Kokoro speaks.

The Kokoro voice model (`onnx-community/Kokoro-82M-v1.0-ONNX`, Apache-2.0, about 90 MB), its stock voices and Whisper (`onnx-community/whisper-tiny.en`, MIT, about 40 MB) are not stored here. Your browser downloads them once from Hugging Face the first time you use them, and keeps them.
