# XDP Mail Android validation

Use a test installation with synthetic messages. Never send a message during these checks. Do not delete models, accounts or drafts that belong to a user. Keep account names, device identifiers, message contents and access tokens out of logs.

## Build and policy tests

Run from the repository root with Node.js 22, JDK 21 and the Android tools in the README.

```sh
npm ci
node --test tests/*.mjs
classes=$(mktemp -d)
javac -d "$classes" android/app/src/main/java/org/shaper/mail/ModelPolicy.java tests/ModelPolicyTest.java
java -cp "$classes" org.shaper.mail.ModelPolicyTest
npm run android:sync
(cd android && ./gradlew assembleDebug)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The debug package is `pro.xavdp.mail.debug`. It has its own data directory. Record the exact Git revision, Android version, ABI, total RAM and build variant with the results. A successful build or an isolated engine benchmark does not establish that the full feature works on a phone.

## Download and memory checks

1. Open Settings → AI assistant. Record the available memory and the recommendation before downloading. Check that unavailable models are greyed out and that each one has a reason.
2. Connect to Wi-Fi. Leave cellular downloads disabled. Start a download, cancel it and check that a partial file is never offered as an installed model.
3. Download Proofbird and LFM2.5 separately. Expect progress to reach 100% only after the native plugin verifies the length and SHA-256 digest and moves the file into place. Run each model's built-in test. Installing Proofbird must preserve the selected writing model.
4. In a disposable debug installation, compare the files against the catalogue in `LocalAiPlugin.java`. After a cold restart, check that a corrupted test copy is rejected before inference. Restore by downloading the model again.
5. Check the memory limits using the policy tests. On the phone, recheck status before each task. Android can reclaim memory while other apps are running.

```sh
adb shell run-as pro.xavdp.mail.debug ls -l files/models
adb shell run-as pro.xavdp.mail.debug sha256sum files/models/proofbird-fr.onnx files/models/LFM2.5-1.2B.gguf
```

## Offline acceptance checks

Enable airplane mode on the test device. Confirm that Wi-Fi and mobile data are off. Restart the app before the first test. Use a test mailbox with cached messages. Avoid changing connectivity on a phone in active use.

| Task | Synthetic input or action | Acceptance criterion |
| --- | --- | --- |
| Proofread French | Les enfants joue dans le jardin. | Suggest the plural verb “jouent”. Keep the other words and punctuation. |
| Proofread English | She work in London. | Suggest “works” and keep the location. |
| Proofread Spanish | La reunion es el jueves. | Restore “reunión” and preserve the day. |
| Preserve text | Include a line break, a quoted reply, a signature, 14h30 and 45 €. | Preserve these elements. Rejecting a suggestion leaves the draft unchanged. |
| Rewrite | Request a shorter version of a two-sentence draft. | Show an editable or rejectable proposal. Never silently replace the original. |
| Reply | Ask Camille whether Thursday at 14:30 works. Availability is unconfirmed. | Keep the time and uncertainty. Require review before opening the composer. Never send automatically. |
| Dictate | Use a supported offline language pack, then repeat with microphone access denied. | Produce editable instructions locally or explain unavailability. Keep typing available. |
| Languages | Switch between French, English and Spanish. Restart each time. | Persist the selection. Check labels, dates, reply language and notices. Select the matching model independently of the UI language. |
| Remove models | Delete only the newly installed test models. Restart offline. | Removed models disappear from installed choices. Basic rules remain available. No remote generation occurs. |

For each model, record the cold start, five warm runs, median latency and peak observed process PSS. Sample `adb shell dumpsys meminfo pro.xavdp.mail.debug` during inference and again after the 20-second Proofbird idle timeout. Distinguish an unavailable feature from a failed test and an untested feature. Restore the original connectivity settings when done.
