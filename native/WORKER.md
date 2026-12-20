# Optional Linux CPU worker

Use a C++17 compiler, CMake, Ninja, Bash, curl and the same pinned llama.cpp build as the Android target. Build from the repository root.

    export MAIL_BUILD_DIR=/absolute/path/to/build-cache
    bash native/build.sh worker

The binary is written to $MAIL_BUILD_DIR/mail-cpu. Run it with a single absolute GGUF path. Model verification and access control belong to the supervisor. Keep the model and executable read-only for the service user. The build downloads source when absent from the cache. Inference uses only local files and standard streams.

Use one supervised process per customer and an independent IPC endpoint for each authorized client. A trusted parent writes two NUL-terminated UTF-8 fields, first the system instruction and then the user text. Reject embedded NULs before writing and limit inputs to 2048 and 8192 bytes respectively. Read one NUL-terminated UTF-8 response before sending the next request. Discard stderr. Terminate on timeout, incomplete output or a malformed response. Never treat output as a command or submit it for delivery.

The worker loads one model on first use and creates a new context and sampler for every request. It generates at most 192 tokens. This target does not alter the Android JNI path. The model license is independent of the application license.
