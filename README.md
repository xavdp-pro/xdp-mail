# XDP Mail for Android

Copyright 2026 XDP Advanced Dynamic AI Systems LLC

SPDX-License-Identifier: GPL-3.0-or-later

XDP Mail is free software. You can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. This program is distributed without any warranty, including the implied warranties of merchantability and fitness for a particular purpose. See LICENSE for details.

## Build 1.1.0 (version code 7)

Use Linux x86_64, Node 22, npm, JDK 21, Android SDK 36, NDK 27.2.12479018, CMake, Ninja, Bash, curl, tar and sha256sum. Export JAVA_HOME and ANDROID_HOME. The Gradle wrapper downloads Gradle 8.11.1. The native build downloads and checks llama.cpp b13540. Its cache can be pre-seeded by placing the pinned llama.tar.gz in MAIL_BUILD_DIR as specified in native/build.sh. No payment settings or developer credentials are needed.

    npm ci
    node --test tests/*.mjs
    npm run android:sync
    cd android
    ./gradlew assembleDebug

Install app/build/outputs/apk/debug/app-debug.apk with adb install -r. The debug application ID ends in .debug. For a release, run ./gradlew assembleRelease without a keystore and sign the unsigned APK with your own Android signing key using apksigner. A different signing certificate cannot update the official installation. Back up your data before switching distributions.

## Scope and dependencies

The GPL grant covers original XDP Mail Android code. Third-party components retain their licenses. The distribution site, hosted services and private signing keys are separate. No model weights are bundled. Email works without model downloads. IMAP and SMTP communicate with your provider. Automatic discovery can query DNS and mail configuration services. The optional model downloads come from Hugging Face. The app uses the Android on-device speech recognizer only when available.

- Proofbird GECToR French, Apache-2.0. See public/proofbird-notice.txt and public/apache-license.txt. src/ai/proofbird-data.json is the extracted vocabulary from tokenizer.json and ordered labels from config.json at https://huggingface.co/proofbird/gector-bert-fr/tree/2b74e8c15e6b305a9030163dfc26e882ebfe5942 . The app applies a restricted set of edits.
- Optional Liquid AI LFM2.5 1.2B weights have separate commercial limitations. See public/liquid-license.txt. Optional Qwen 2.5 0.5B and 1.5B weights are under Apache-2.0.
- llama.cpp (MIT), ONNX Runtime (MIT), Capacitor (MIT), React (MIT), Lucide (ISC), DOMPurify (Apache-2.0 or MPL-2.0), AndroidX (Apache-2.0), Android JavaMail and Activation (CDDL/GPL with Classpath Exception), Gradle wrapper (Apache-2.0). See the dependency manifests and upstream notices.

Source repository: https://mail.xavdp.pro/xdp-mail.git
Contact: xavier@xavdp.pro
