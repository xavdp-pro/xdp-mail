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
javac -d "$classes" android/app/src/main/java/org/shaper/mail/ModelTransfer.java tests/ModelTransferTest.java tests/ModelRouteTest.java tests/ModelStopTest.java tests/ModelSocketTest.java
java -cp "$classes" org.shaper.mail.ModelTransferTest
java -cp "$classes" org.shaper.mail.ModelRouteTest
java -cp "$classes" org.shaper.mail.ModelStopTest
java -cp "$classes" org.shaper.mail.ModelSocketTest
javac -d "$classes" android/app/src/main/java/org/shaper/mail/VoiceLanguage.java tests/VoiceLanguageTest.java
java -cp "$classes" org.shaper.mail.VoiceLanguageTest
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
5. With a controlled test network, open the download confirmation on unmetered Wi-Fi. Change the connection to metered before confirming. Verify the prompt closes or the transfer is refused. Reopen it and check the size and warning in each language. Do not incur data charges. Repeat during transfer and verify that the partial file survives and no new request is made over the replacement network. Resume over Wi-Fi and check the final digest. An intact complete partial file should still install offline.
6. Check the memory limits using the policy tests. On the phone, recheck status before each task. Android can reclaim memory while other apps are running.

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
| Repeated text | Type “Les enfants joue.” twice and paste a third copy on a separate line starting with >. | Suggest “jouent” in both editable sentences. Preserve the quoted copy. |
| Preserve text | Include a line break, a quoted reply, a signature, 14h30 and 45 €. | Preserve these elements. Rejecting a suggestion leaves the draft unchanged. |
| Rewrite | Request a shorter version of a two-sentence draft. | Show an editable or rejectable proposal. Never silently replace the original. |
| Reply | Ask Camille whether Thursday at 14:30 works. Availability is unconfirmed. | Keep the time and uncertainty. Require review before opening the composer. Never send automatically. |
| Dictate | Use a supported offline language pack, then repeat with microphone access denied. | Produce editable instructions locally or explain unavailability. Keep typing available. |
| Languages | Switch between French, English and Spanish. Restart each time. | Persist the selection. Check labels, dates, reply language and notices. Select the matching model independently of the UI language. |
| Remove models | Delete only the newly installed test models. Restart offline. | Removed models disappear from installed choices. Basic rules remain available. No remote generation occurs. |

For each model, record the cold start, five warm runs, median latency and peak observed process PSS. Sample `adb shell dumpsys meminfo pro.xavdp.mail.debug` during inference and again after the 20-second Proofbird idle timeout. Distinguish an unavailable feature from a failed test and an untested feature. Restore the original connectivity settings when done.

## Development branch checks after 1.1.0

- Interrupt a model transfer and reopen settings. Check the retained byte count. Resume over Wi-Fi and verify the full digest. Explicit cancellation or deletion must remove the partial file.
- Open an assisted draft and review the sender, recipients, attachments, links and body. Dismiss the review, reopen the saved draft and confirm that review is still required. Stop before sending.
- On a fresh install with on-device recognition, verify one Android microphone prompt on first launch. Test grant and denial separately. Neither may start listening. Reopen, rotate and update the app, checking for no startup prompt and working manual input. On unsupported devices check that no launch prompt appears. Test explicit dictation after a one-time grant expires.
- Set each interface language in turn. Dictation uses the interface language. The separate proofreading selector does not change it. Opening the reply dialog must not start recording or ask for microphone permission.
- For a missing downloadable speech pack, verify the displayed locale and check that no request is made until the explicit download action. Deny or cancel the system request and verify typing still works. A submitted request must never be treated as an installed model. Recheck after installation.
- On Android 13 and later, inspect the offline pack status. Prefer an installed regional variant of the requested language over a missing default pack. If Android reports a pending or missing pack, keep typing available and check again after installation. Android 12 and providers without a language inventory may report unknown support. Only the on-device recognizer may be attempted.
- With a suitable offline pack installed, tap the dictation button. Deny microphone access once, then test with permission on a dedicated device. Cancel mid-sentence and verify that capture stops before the confirmation prompt. Discard only the latest take, then repeat and keep it. Check that the existing instructions survive both actions. Verify the elapsed timer advances across pauses. Dictate multiple phrases with long pauses, then stop and verify reviewable text, no duplicate segments, and no restart. Verify the microphone also closes when switching apps. Test a long utterance that exceeds the 600-character limit. Confirm that no truncated instruction is submitted to the writing model.
- Record the Android version, recognition provider, reported locale, presence of the offline pack and observed transcription for synthetic speech only. Treat pack discovery and successful transcription as separate results.

## Direct paragraph dictation

1. Open a synthetic reply with a signature and quoted conversation. Disable the writing model. Open the microphone dialog. Verify there is no automatic microphone request. Repeat with all three interface languages.
2. Dictate a sample and cancel. Check that the draft did not change. Repeat with microphone permission denied. Confirm manual entry remains available.
3. Insert two lines including literal characters such as `<b>Camille</b>`. Verify they appear as plain text between the original message and its signature. Verify the quote and signature remain intact. Do not send.
4. Change the draft while the dialog is open in the harness. A stale transcript must not overwrite it. Reopen, insert a paragraph, then choose Send. Check that review is required. Choose Edit.
5. Check references such as `REF-document-123`, `work/example` and `reunion.pdf` alongside valid grammar corrections. The references must stay unchanged.

## Draft isolation and review persistence

Use two synthetic mailboxes. Leave the delivery bridge disconnected.

- In a new draft in A, fill To, Cc, Bcc and Subject, add an attachment and write a paragraph. Switch to B. An empty B draft must have none of A's values. Return to A and verify restoration, including the attachment. Attachments are memory-only while this composer is open. Reattach files after closing the composer.
- Select messages with identical folder names and UIDs in A and B. Reply to A's message using B as the sender. Reopen B's own message. Its reply must not load the draft written in response to A.
- Save a dictated paragraph as a template. Reuse it in a fresh draft. Require final review. Older templates and drafts without an explicit review flag also require review. New, entirely manual templates keep the ordinary workflow.
- Simulate a full draft store. The close button and Android Back must keep unsaved text visible, with retry and an explicit discard confirmation. Cancel discard and retry after restoring space. Reopen the draft and verify that the review requirement survives.
- Simulate an unreadable draft store. Check that the editor never saves a blank draft over it. Restore the store and retry loading.

These changes are on the development branch. On 1.1.0, select the sender before filling in a message. Recheck all recipients, including Bcc, the subject and attachments whenever changing the sender.

Save a template from a synthetic reply with a distinct subject, marked signature and quoted text. The template must contain only the intended reusable body, with no inherited subject, signature or blockquote. The original draft must retain those elements. Manually pasted excerpts without markup still need review. The update does not edit previously stored templates.

## Reply decisions

Use synthetic instructions such as “Decline the quote for 450 EUR”, “Demander de suspendre le paiement de 45 EUR” and “Aceptar el presupuesto de 450 EUR”. Check that the draft does not claim a request was already made, change the decision, or offer to negotiate without being asked. Compare the original instruction and preview before opening the draft. The review step remains mandatory.

The local guard compares selected decision words and payment states. It can miss role reversals or additions. It may also block valid synonyms or polite negative constructions. If it blocks the result, the instruction remains editable. No recipient is contacted. This check is separate from the spelling and grammar path.

### Checking a downloaded model (development branch)

Open the local AI settings and choose Verify for a stored model. The check runs locally against the expected size and SHA-256 in the catalog. It works without a connection or enough free RAM for inference. Checking a loaded model releases its inference session, so the next request can take longer.

The status screen uses file metadata and a process-local cache. A fresh process checks a complete file before first use. Manual verification reads all bytes of a correctly sized file even if its timestamp is unchanged. The cache cannot detect every edit between checks.

A damaged model is excluded from inference. You can delete it or confirm a replacement download subject to the usual network, storage and memory checks. The replacement is validated before installation. Check that the other models remain available. Run destructive tests only on disposable copies.

### Finishing an interrupted installation

If a transfer stopped after receiving the last byte, open local AI settings and choose **Verify and install**. The app checks the complete temporary file against the catalog and replaces the target only on success. This action never downloads missing bytes, including if the file changes between confirmation and verification. A short file remains available for an explicit resume. A full file with a wrong checksum is discarded. Memory and device eligibility still apply. Test with disposable data and verify the previous target remains intact after failed checks.

### Verbatim text in proofreading

Proofreading skips common quoted excerpts, Markdown inline and fenced code, and pasted reply lines beginning with >. For example, in “The code is «she work in London». She work in London.” only the last verb should change. Delimiters are recognized in plain text. Ambiguous apostrophes, nested or unmatched delimiters and rich text without literal markers may not be recognized. Review the proposed edits before applying them. This behavior applies to proofreading. Rewriting remains a separate action.

### Spanish verb accents

In proofreading mode, preserve ambiguous forms such as “pago” and “pagó”. Both can be valid but refer to different speakers and times. The filter rejects a change between accent variants when both forms appear in the bundled Spanish verb table. It also checks final accented é, í and ó when either form is a known verb. This can leave genuine typos for manual review. Other accent corrections such as “reunion” to “reunión” remain available. This filter cannot identify every change of meaning.

## Resume an interrupted reply

Save a synthetic reply with a distinct subject, To, Cc, Bcc, signature, quotation and one attachment. Close the composer and open a generated reply for the same message and sender.

1. Press Back at the insertion prompt. Check the original draft is unchanged and the suggestion is absent.
2. Repeat and add the suggestion. Verify the original text, headers, one signature and one quotation remain. Close, reopen and check that final review is still required.
3. Check both the editor and final review warn about missing attachments. Reattach a file and verify its name in review. Stop before sending.
4. Simulate a failed draft read. Verify editing stays blocked until a successful retry, then decline insertion.

Files live only in composer memory. New drafts store an attachment count without file names or contents. This reminder cannot identify a replacement file or detect missing attachments from older drafts without a count.

## Reopen settings during a model transfer

With a synthetic test installation, start a model download on Wi-Fi. Leave settings and reopen them while the transfer is stalled. Check that the progress indicator and cancel control are present before another network event. Cancel only the test transfer. A delayed cancellation for a different model must leave the current transfer alone.

Check that a completed partial file being verified shows verification status. During transfer, writing and model-based proofreading must be unavailable. French rules can still run. Once the transfer ends, check the installed state and memory limits again. A slower response from an earlier status check must not restore a superseded recommendation.

Each transfer has its own ID. Test two consecutive attempts for the same model. A cancellation carrying the first attempt's ID must not stop the second attempt. An absent ID, a different model, or no active transfer must return a negative acknowledgement. When settings reopen, the transfer ID in the status snapshot must match the one in progress events.

## Generated reply fidelity

Using synthetic instructions, ask a recipient to send a document, ask whether Thursday works and accept a quote. Repeat in French, English and Spanish. Check that the reply does not promise to send the document on the author's behalf, drop the question, merely repeat the instruction or thank the recipient for accepting the quote. Rejected suggestions must leave the instruction editable.

The checks recognize selected word patterns only. They can reject valid paraphrases or miss changes in who does what. Read each draft, including the names, intended actions, timing and tone, before deciding whether to use it.

## Keep edits while reviewing a reply

Use a synthetic instruction, generate a reply and manually edit the preview. Switch to the instruction and reopen the reply without generating again. Verify all edits remain. Then change the instruction, request a replacement and simulate a failed generation. Review the previous reply and return to the new instruction. Check each preview is paired with its own instruction. A successful replacement may replace manual edits only after confirmation.

Press Back or Escape with unsaved text in a reply or paragraph preview. Continue editing and confirm the text remains. Discard explicitly and verify the underlying composer did not change. During speech recognition Back requests that listening stop first. These unsaved previews live in memory only. Closing the window or Android terminating the process can discard them.

## Interrupted offline voice input

Only perform live audio checks with a consenting tester in a quiet environment using synthetic text. In a separate QA installation, verify that the initial permission prompt never starts capture while the activity is paused. Denying permission must leave typing available.

With permission granted, start dictation and leave the activity. Confirm the Android microphone indicator clears, the previous text remains unchanged and returning to the editor does not resume a recording. Repeat with Stop and Back immediately before the final word is recognized. A late result must not append text. Start a fresh session and confirm only its transcript appears for review. Repeat for each installed offline language in airplane mode, without sending mail.

A simulated recognition listener can validate callback handling. It cannot verify microphone release by the device speech service, transcription quality or the presence of system language packs.

## Pasted correspondence

In the development build, paste a short draft followed by a conventional plain-text signature delimiter (two hyphens on a separate line), a reply attribution or a forwarded message header. Put deliberate errors in both sections. Check that the spelling preview changes only the new draft, including when the UI language differs from the quoted message. Review the result after applying it, saving and reopening. Test rewriting separately. The recognized tail must stay outside the assistant input and must remain in the draft.

The first recognized boundary ends the editable portion for this operation. Inline replies below it are excluded too. A single sender line, a custom footer without a delimiter or an unfamiliar attribution may go undetected. Inspect the preview. Rewriting replaces the editable body with plain text and may discard rich formatting.
