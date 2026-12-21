# Offline message reader

Open a message, tap **Listen** and select a voice using the language control. Download once on an unmetered connection. Tap **Listen** again after verification. Use **Pause**, **Resume** or **Stop**. To delete a voice, open the language control, choose **Delete voice** and confirm. Switching messages or leaving the app stops reading.

Downloads contact the pinned Hugging Face model host and its delivery network. The request contains a fixed voice path, never message text. No speech service or cloud fallback is used. Synthesis uses the message body and may include quoted text. Plain text is preferred. The HTML fallback uses an inert template. Audio is streamed to the Android media output and is not saved by the reader. Choose a private output before playing confidential mail.

## Local streaming

When the reader checks an installed voice in the foreground, it can preload the model if memory allows. Synthesis starts only on Listen. Piper generates short text segments while a second thread sends earlier audio to Android. The queue holds at most two waiting segments. Pause suspends playback and further generation at segment boundaries. Stop discards queued audio. The reader releases the model after 45 seconds of inactivity, on a voice change or when the app leaves the foreground. An immediate first tap or a cold restart can still incur model loading time.

## Build and attribution

The direct and Play configurations use the existing ONNX Runtime for Android and [piper-phonemize 1.6.1](https://github.com/csukuangfj/piper-phonemize/tree/v1.6.1), including eSpeak NG. The frontend is GPL-3.0-or-later. The Gradle preparation task pins the AAR by SHA-256. For an offline build, populate the cache while online first.

```sh
bash native/phonemizer.sh "${GRADLE_USER_HOME:-$HOME/.gradle}/caches/xdp-mail/piper-phonemize-1.6.1.aar"
```

The F-Droid configuration excludes this binary dependency and the reader plugin pending a source build of its frontend. The application stores each user-selected model in private storage. The voice configurations under android/app/src/reader/assets/voices are from the following revisions of [Piper voices](https://huggingface.co/rhasspy/piper-voices). See the individual model cards for training data and attribution.

| Language | Voice | Dataset credit | Size |
| --- | --- | --- | --- |
| French | [Siwis](https://huggingface.co/rhasspy/piper-voices/blob/f5a6e9094787fd865d65cb024472f977f9c542b5/fr/fr_FR/siwis/medium/MODEL_CARD) | [SIWIS French Speech Synthesis Database](https://datashare.is.ed.ac.uk/handle/10283/2353), CC BY 4.0 | 63.2 MB |
| English | [LJ Speech](https://huggingface.co/rhasspy/piper-voices/blob/496a42ec36e99a5b544de784a102fbbb35b9967d/en/en_US/ljspeech/medium/MODEL_CARD) | [LJ Speech](https://keithito.com/LJ-Speech-Dataset/), public domain | 63.5 MB |
| Spanish | [Sharvard](https://huggingface.co/rhasspy/piper-voices/blob/f5a6e9094787fd865d65cb024472f977f9c542b5/es/es_ES/sharvard/medium/MODEL_CARD) | [Sharvard speech corpus](https://datashare.ed.ac.uk/handle/10283/574), CC BY 3.0 | 76.7 MB |

## Acceptance

Use a synthetic message. Check the first download and cancellation, verify removal and re-download, disconnect, then listen in each language. Pause while audio is buffered, resume, stop, change accounts and leave the activity. Confirm that no speech resumes unexpectedly on return and that UI controls remain responsive. Check an interruption from another audio app, a long message, an empty body and a device under memory pressure.
