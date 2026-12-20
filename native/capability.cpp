#include <jni.h>
// Preserve installation on older Android phones without offering unusable GGUF files.
extern "C" JNIEXPORT jboolean JNICALL
Java_org_shaper_mail_LocalAiPlugin_engineAvailable(JNIEnv *,jclass){
#ifdef MAIL_INFERENCE
    return JNI_TRUE;
#else
    return JNI_FALSE;
#endif
}
