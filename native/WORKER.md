# Optional Linux CPU worker

Use a C++17 compiler, CMake, Ninja, Bash, curl and the same pinned llama.cpp build as the Android target. Build from the repository root.

    export MAIL_BUILD_DIR=/absolute/path/to/build-cache
    bash native/build.sh worker

The binary is written to $MAIL_BUILD_DIR/mail-cpu. Run it with a single absolute GGUF path. Model verification and access control belong to the supervisor. Keep the model and executable read-only for the service user. The build downloads source when absent from the cache. Inference uses only local files and standard streams.

Use one supervised process per customer and an independent IPC endpoint for each authorized client. A trusted parent writes two NUL-terminated UTF-8 fields, first the system instruction and then the user text. Reject embedded NULs before writing and limit inputs to 2048 and 8192 bytes respectively. Read one NUL-terminated UTF-8 response before sending the next request. Discard stderr. Terminate on timeout, incomplete output or a malformed response. Never treat output as a command or submit it for delivery.

The worker loads one model on first use and creates a new context and sampler for every request. It generates at most 192 tokens. This target does not alter the Android JNI path. The model license is independent of the application license.

## Optional Linux proofreading worker

This separate CPU backend runs the same restricted Proofbird correction pipeline as Android. Use Node 22, C++17 and compatible ONNX Runtime headers and library (tested with the Linux x86-64 CPU library 1.21, API 21). Build from the repository root with the header directory and library path set explicitly.

    g++ -O2 -Wall -Wextra -std=c++17 -I"$ORT_INCLUDE" native/proof-cpu.cpp "$ORT_LIBRARY" -o native/proof-cpu

Provision the three pinned model.onnx artifacts in the Android LocalAiPlugin catalogue as models/fr.onnx, models/en.onnx and models/es.onnx. Retain the licenses and attributions linked in the project README, including the Spanish CC BY 4.0 notice. Model files and runtime binaries are not part of the repository. Make binaries, source and model files immutable to the service identity. Do not mount them into a public web root. The following example assumes execution at the project root.

```js
import {proofWorker} from './native/proof-cpu.mjs';
import {resolve} from 'node:path';
const proof = await proofWorker({binary:resolve('native/proof-cpu'),models:resolve('models')});
try {
  const text = await proof.generate({action:'fix',language:'en',text:'She work in London.'});
  if (text !== 'She works in London.') throw Error('Unexpected correction');
} finally {
  proof.close();
}
```

Initialization verifies all three SHA-256 digests. A missing, altered or unreadable file stops initialization. Only the fix operation is accepted. Pass fr, en or es and at most 1200 UTF-16 code units. Concurrent requests return busy. A draft starts a fresh CPU session with two inference threads only when a sentence has an editable token. Fully protected drafts skip process launch. Predictions are scoped to one request. The default 60-second timeout kills the native child. The helper is an internal pipe protocol and must never be exposed to a network client. Only word-aligned, filtered changes are returned. Show them to the author before applying. An unchanged result does not certify grammatical correctness.
