# Android distribution checks

The direct APK from tag v1.1.0 is the public release. The store builds below are unsigned development artifacts. They still use pro.xavdp.mail and version code 7. Do not install them over a signed package, upload them or replace the published APK.

| Build | Output | Optional model downloads | External checkout |
| --- | --- | --- | --- |
| Direct | APK | Proofbird, Qwen and Liquid | Hidden unless a valid product URL is configured |
| F-Droid candidate | Unsigned APK | Proofbird and Qwen | Excluded |
| Google Play candidate | Unsigned AAB | Proofbird, Qwen and Liquid | Excluded |

These catalogues describe this branch. The released APK only has French proofreading. No weights ship inside the store packages. Downloads contact the model host. Inference runs locally. IMAP and SMTP still communicate with the configured mail provider.

## Local validation

Use the Android build prerequisites in the README, Linux, unzip, readelf and Android build tools 35.0.0. Set ANDROID_HOME and, if needed, BUILD_TOOLS_VERSION. Put bundletool on PATH or set BUNDLETOOL to an executable wrapper for its CLI. Run each build sequentially in a clean checkout. Both use the same generated web assets.

```sh
npm ci
node --test tests/*.test.mjs
bash scripts/store-build.sh fdroid
node scripts/check-store.mjs fdroid android/app/build/outputs/apk/release/app-release-unsigned.apk
bash scripts/store-build.sh play
node scripts/check-store.mjs play android/app/build/outputs/bundle/release/app-release.aab
npm run android:sync
```

The last command restores the direct channel. Gradle rejects a mismatch between the Vite marker and mailChannel. Store tasks bypass direct signing configuration. The checker inspects the package ID, target SDK, catalogue URLs, payment strings, signing indicators and 64-bit ELF segments. It runs zipalign on the APK and bundletool validation on the AAB. Static checks do not test execution on a 16 KiB device.

## Before submission

- Allocate a new version code, freeze a reviewed revision and match all localized listings, changelogs, source links and checksums to that revision. Confirm the signing and update path for each channel.
- Review every model license, attribution, download host and consent flow. Liquid is omitted from the F-Droid catalogue. Review npm tooling and native binaries, Maven dependencies and the pinned llama.cpp archive against the [F-Droid inclusion policy](https://f-droid.org/en/docs/Inclusion_Policy/). Validate a clean build with fdroidserver and the [metadata reference](https://f-droid.org/en/docs/Build_Metadata_Reference/).
- Test the generated splits on physical devices, including a [16 KiB environment](https://developer.android.com/guide/practices/page-sizes). Recheck [target SDK requirements](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en), privacy disclosures, permissions and store declarations.
- Obtain explicit approval before submission. Keep only the direct APK link active while store availability is unconfirmed.

## Optional direct purchase

Checkout is opt-in and limited to a single one-time digital product. Old annual and lifetime link settings do not activate it. Leave VITE_DODO_AI_ENABLED unset for normal development and distribution. The free 1.1.0 release already includes optional local AI. Its existing features do not require a purchase.

For a local test with an actual sandbox product, use Vite development mode with VITE_DODO_AI_ENABLED set to true, VITE_DODO_AI_LINK set to a public test product link and VITE_DODO_AI_EUR_CENTS set to the matching integer price. Never put merchant credentials in Vite configuration. Development requires the test host. Direct production builds require the live host. Both store channels exclude the checkout component.

The proposed purchase delivers a signed multilingual APK and the corresponding GPL source. Models are downloaded separately. The checkout return page cannot grant access. Configure and test [Dodo Digital Files](https://docs.dodopayments.com/features/digital-product-delivery) before enabling any live offer. Confirm price, delivery, compatibility information, customer support and release approval first.
