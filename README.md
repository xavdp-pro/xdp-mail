# XDP Mail for Android

This development branch adds optional English and Spanish proofreading. The signed 1.1.0 download supports French proofreading only.

XDP Mail is a multi-account IMAP and SMTP client for Android 8 and later. The interface supports English, French and Spanish. Email works without AI models. Optional models run on the device.

See [offline message reading](docs/READ-ALOUD.md) for voice downloads, playback and attribution.
[Download the signed APK](https://mail.xavdp.pro/XDP-Mail-1.1.0.apk) · [Check the release digest](https://mail.xavdp.pro/SHA256SUMS) · [Read the Android test guide](docs/ANDROID-VALIDATION.md) · [Check store builds](docs/DISTRIBUTION.md)

On this development branch, edited drafts are saved locally after a 400 ms pause in typing and on Android pause or page hide. An accepted reply is saved when opened in the composer. Suggestions still in preview are not applied automatically. Reopened assisted drafts require review before sending. Attachments remain in memory, so check the attachment warning after reopening. An abrupt process kill before the save or a storage error can still lose recent edits.

## Get started

1. Install the APK and add a mailbox. Use the IMAP and SMTP settings supplied by your email provider. Some providers require an app password.
2. Choose a language in Settings. Open **AI assistant** to see available models and the recommended writing model.
3. Download only the models you need. Use Wi-Fi for large files. The app verifies each file before installation.
4. Select the draft language and choose **Spelling and grammar** for conservative corrections. Use **Rewrite** for alternative wording. To draft a reply, type or dictate your instructions, review the proposal and open the composer. Check the recipient, commitments, dates and amounts before sending.

## Model compatibility

Neural models require ARM64. The thresholds below use decimal units. Usable memory is available RAM minus the Android low-memory threshold. When Android reports low memory the app treats usable RAM as zero. Each download also needs 150 MB of spare storage beyond the file size.

| Model | Purpose | Download | Minimum total RAM | Minimum usable RAM |
| --- | --- | ---: | ---: | ---: |
| Proofbird GECToR | French proofreading | 420 MB | 2.6 GB | 1.2 GB |
| Proofbird GECToR | English proofreading | 433 MB | 2.6 GB | 1.2 GB |
| Proofbird GECToR | Spanish proofreading | 438 MB | 2.6 GB | 1.2 GB |
| Liquid AI LFM2.5 1.2B | Replies, rewriting and summaries | 696 MB | 3.5 GB | 1.2 GB |
| Qwen 2.5 0.5B | Lightweight writing | 491 MB | 2.6 GB | 850 MB |
| Qwen 2.5 1.5B | Writing | 1.12 GB | 5.2 GB | 1.5 GB |

On compatible phones, Android skips weight repacking when usable memory is below 1.6 GB for Liquid or 2.1 GB for Qwen 1.5B. This reduces peak memory and can make generation slower. The app checks available memory again immediately before generation. Limits are estimates, and the total RAM and processor requirements still apply.

The local engine rejects instructions beyond its token budget and unfinished output at the generation limit. Shorten the request and retry. Small writing models can miss conditions or change decisions. The review filter can reject most proposals for complex instructions. Review every suggestion before using it.

Proofbird is independent of the writing model. Choose FR, EN or ES in the draft toolbar. The proofreading language is independent of the interface. English and Spanish require the corresponding Proofbird download. Basic French rules remain available without a model. Rewriting and generated replies require a compatible installed writing model. Offline dictation requires Android 12 or later and a compatible on-device recognizer for the selected language.

On first launch after a fresh installation, Android asks for microphone access if on-device recognition is available. You can decline and still use mail. Granting access does not start listening. Updates and subsequent launches skip the prompt. If you later choose dictation, Android may ask again or require enabling microphone access in app settings.

To dictate a paragraph in an Android draft, tap the microphone in the formatting toolbar, then choose **Dictate offline**. Dictation uses the interface language. Review or edit the transcript, then choose **Add to draft**. It inserts plain text before the signature and quoted conversation. The full-screen editor keeps listening across pauses by restarting the on-device recognizer. Short gaps are possible between recognition requests. Partial text depends on the Android service. Tap **Stop dictation** to finish and review. **Continue dictation** appends to your text. **Cancel** stops the microphone and lets you keep or discard the new words without losing earlier text. Leaving the app closes the microphone. Paragraph dictation has no 600-character limit. Instructions for generated replies must fit within 600 characters before generation. This path does not use a writing model. Cancel to leave the message untouched. Review the final draft before sending.

On Android 13 and later, if the on-device recognizer offers a missing speech pack, choose **Download speech pack** to ask Android to fetch that locale. This action needs a connection. It passes the locale and recognition settings without message text or microphone input. Choose **Check again** after installation. You can always type instead.

Within one proofreading request the app reuses predictions for identical token sequences and word boundaries. It checks each occurrence separately against protected text. The prediction cache is discarded after the request. A passage consisting entirely of protected text or punctuation needs no neural inference.

Proofreading skips tokens that look like file paths, addresses, domains or hyphenated identifiers. This can leave ordinary hyphenated words uncorrected. Capitalized words are also protected, so spelling mistakes at the start of sentences may remain. Always check the proposed changes.

Rewrites are screened for changes to selected actions, dates, amounts and conditions. The check uses a limited French, English and Spanish vocabulary. It can reject valid synonyms or miss changes to the person responsible. Review both versions before applying. Proofreading and reply instructions follow separate paths.

## Data flow

The Android client caches messages in SQLite. Android Keystore protects the keys used to encrypt saved credentials. Synchronization and sending contact your mail provider. Automatic setup may query DNS and configuration services using the mailbox domain. Loading remote images can contact the image host. Model downloads use Hugging Face and its delivery network.

Email analysis processes the selected message on the phone. The reply generator receives the instructions you enter. Review the result before opening the composer, which can add your signature and quote the original message.

## Source and contributions

    git clone --branch feature/multilingual-proofreading https://github.com/xavdp-pro/xdp-mail.git
    cd xdp-mail

The main branch contains the latest documentation. Use the v1.1.0 tag to retrieve the published source snapshot. Keep code comments, documentation, tests and commit messages in English. Preserve localized user-facing text and language-specific test samples. Include regression tests with changes to model selection or draft handling.

## Build the 1.2.0 development candidate (version code 8)

Use Linux x86_64, Node 22, npm, JDK 21, Android SDK 36, NDK 27.2.12479018, CMake, Ninja, Bash, curl, tar and sha256sum. Export JAVA_HOME and ANDROID_HOME. The Gradle wrapper downloads Gradle 8.11.1. The native build downloads and checks llama.cpp b13540. Its cache can be pre-seeded by placing the pinned llama.tar.gz in MAIL_BUILD_DIR as specified in native/build.sh. No payment settings or developer credentials are needed.

    npm ci
    node --test tests/*.mjs
    npm run android:sync
    cd android
    ./gradlew assembleDebug

Install app/build/outputs/apk/debug/app-debug.apk with adb install -r. The debug application ID ends in .debug. For a release, run ./gradlew assembleRelease without a keystore and sign the unsigned APK with your own Android signing key using apksigner. A different signing certificate cannot update the official installation. Back up your data before switching distributions.

## License and dependencies

Copyright 2026 XDP Advanced Dynamic AI Systems LLC

SPDX-License-Identifier: GPL-3.0-or-later

XDP Mail is free software. You can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. This program is distributed without any warranty, including the implied warranties of merchantability and fitness for a particular purpose. See LICENSE for details.

The GPL grant covers original XDP Mail Android code. Third-party components retain their licenses. The distribution site, hosted services and private signing keys are separate. No model weights are bundled. Email works without model downloads. IMAP and SMTP communicate with your provider. Automatic discovery can query DNS and mail configuration services. The optional model downloads come from Hugging Face. The app uses the Android on-device speech recognizer only when available.

- Proofbird GECToR French, Apache-2.0. See public/proofbird-notice.txt and public/apache-license.txt. src/ai/proofbird-data.json is the extracted vocabulary from tokenizer.json and ordered labels from config.json at https://huggingface.co/proofbird/gector-bert-fr/tree/2b74e8c15e6b305a9030163dfc26e882ebfe5942 . The app applies a restricted set of edits.
- [Proofbird English](https://huggingface.co/proofbird/gector-bert-en/tree/354551555cd94befefccfabe3f77abc3a7641ca6) uses Apache-2.0. See public/proofbird-en-notice.txt.
- [Proofbird Spanish](https://huggingface.co/proofbird/gector-bert-es/tree/7673b5073f81645f5d3e1d102f75562d0b4331e4) uses CC BY 4.0. See public/proofbird-es-notice.txt and public/proofbird-es-license.txt.
- To regenerate the English and Spanish data, place tokenizer.json, config.json, verb-form-vocab.txt, NOTICE and LICENSE from the pinned revisions in en/ and es/ under one directory. Run `node scripts/import-proofbird.mjs <directory>` from the repository root. This extracts vocabulary, labels and a subset of verb forms. Model weights stay separate.
- Optional Liquid AI LFM2.5 1.2B weights have separate commercial limitations. See public/liquid-license.txt. Optional Qwen 2.5 0.5B and 1.5B weights are under Apache-2.0.
- llama.cpp (MIT), ONNX Runtime (MIT), Capacitor (MIT), React (MIT), Lucide (ISC), DOMPurify (Apache-2.0 or MPL-2.0), AndroidX (Apache-2.0), Android JavaMail and Activation (CDDL/GPL with Classpath Exception), Gradle wrapper (Apache-2.0). See the dependency manifests and upstream notices.

Source repository: https://github.com/xavdp-pro/xdp-mail
Contact: xavier@xavdp.pro
