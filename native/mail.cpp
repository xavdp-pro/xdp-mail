#include "llama.h"
#include <algorithm>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>
#include <thread>

static std::string generate(const std::string &path, const std::string &system,
                            const std::string &user, int limit, bool lowMemory=false) {
    static std::once_flag init;
    std::call_once(init, [] { llama_backend_init(); });
    using Model = std::unique_ptr<llama_model, decltype(&llama_model_free)>;
    using Context = std::unique_ptr<llama_context, decltype(&llama_free)>;
    using Sampler = std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)>;
    auto options=llama_model_default_params();
    if (lowMemory) options.use_extra_bufts=false;
#ifdef MAIL_WORKER
    // One immutable model path per CPU worker. Only weights span requests.
    static
#endif
    Model model(llama_model_load_from_file(path.c_str(), options), llama_model_free);
    if (!model) throw std::runtime_error("model");
    const auto *vocab = llama_model_get_vocab(model.get());
    auto params = llama_context_default_params();
    params.n_ctx = 2048;
    params.n_batch = params.n_ubatch = 128;
    params.n_threads = params.n_threads_batch = std::clamp(std::thread::hardware_concurrency(), 1u, 4u);
    Context ctx(llama_init_from_model(model.get(), params), llama_free);
    if (!ctx) throw std::runtime_error("context");
    std::vector<llama_token> prompt;
    auto append = [&](const std::string &text, bool special, int budget) {
        std::vector<llama_token> ids(text.size()+8);
        int n = llama_tokenize(vocab,text.data(),text.size(),ids.data(),ids.size(),false,special);
        if(n<0) throw std::runtime_error("tokenize");
        // Dropping the middle can remove a condition or reverse a decision.
        if(n>budget) throw std::length_error("prompt limit");
        prompt.insert(prompt.end(),ids.begin(),ids.begin()+n);
    };
    // Only the template can introduce ChatML control tokens.
    const bool liquid = path.find("LFM2.5") != std::string::npos;
    if (liquid) prompt.push_back(llama_vocab_bos(vocab));
    if (!system.empty()) {
        append("<|im_start|>system\n",true,16);
        append(system,false,512);
        append("<|im_end|>\n",true,16);
    }
    append("<|im_start|>user\n",true,16);
    append(user,false,1740-int(prompt.size()));
    append("<|im_end|>\n<|im_start|>assistant\n",true,16);
    auto decode = [&](llama_token *tokens, int n) {
        if(llama_decode(ctx.get(),llama_batch_get_one(tokens,n))!=0) throw std::runtime_error("decode");
    };
    for(size_t i=0;i<prompt.size();i+=128) decode(prompt.data()+i,std::min<size_t>(128,prompt.size()-i));
    Sampler sampler(llama_sampler_chain_init(llama_sampler_chain_default_params()),llama_sampler_free);
    if (liquid) {
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_penalties(llama_vocab_n_tokens(vocab),64,1.05f,0,0));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_k(50));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_temp(0.1f));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_dist(42));
    } else llama_sampler_chain_add(sampler.get(),llama_sampler_init_greedy());
    std::string output;
    const int maximum=std::clamp(limit,1,256);
    for(int i=0;i<=maximum;++i){
        auto token=llama_sampler_sample(sampler.get(),ctx.get(),-1);
        if(llama_vocab_is_eog(vocab,token)) return output;
        // Allow an end token just after the last permitted output token.
        if(i==maximum) break;
        char buf[1024];
        int n=llama_token_to_piece(vocab,token,buf,sizeof(buf),0,false);
        if(n<0) throw std::runtime_error("piece");
        output.append(buf,n);
        decode(&token,1);
    }
    throw std::length_error("output limit");
}
#ifdef MAIL_WORKER
#include <iostream>
// Local pipes only. The parent bounds input length and serializes requests.
// Each invocation of generate creates a fresh context and sampler.
int main(int argc,char **argv) {
    if (argc != 2) return 2;
    std::string system, user;
    while (std::getline(std::cin,system,'\0') && std::getline(std::cin,user,'\0')) {
        try {
            if (system.size()>2048 || user.size()>8192) return 3;
            auto text=generate(argv[1],system,user,192);
            if (text.empty() || text.find('\0')!=std::string::npos) return 4;
            std::cout << text << '\0' << std::flush;
        } catch (...) { return 5; }
    }
    return 0;
}
#elif defined(MAIL_SMOKE)
#include <iostream>
int main(int argc,char **argv){
    if(argc!=2) return 2;
    std::string system,user;
    std::getline(std::cin,system,'\0');
    std::getline(std::cin,user,'\0');
    std::string text;
    try { text=generate(argv[1],system,user,110); }
    catch(const std::length_error &) { return 6; }
    std::cout << text << std::endl;
    return text.empty();
}
#else
#include <jni.h>
extern "C" JNIEXPORT jbyteArray JNICALL
Java_org_shaper_mail_LocalAiPlugin_infer(JNIEnv *env,jclass,jbyteArray path,jbyteArray system,jbyteArray user,jint limit,jboolean lowMemory){
    auto read=[env](jbyteArray data){
        std::string s(env->GetArrayLength(data),'\0');
        env->GetByteArrayRegion(data,0,s.size(),reinterpret_cast<jbyte*>(s.data()));
        return s;
    };
    try {
        auto result=generate(read(path),read(system),read(user),limit,lowMemory==JNI_TRUE);
        if(result.empty()) return nullptr;
        auto bytes=env->NewByteArray(result.size());
        if(bytes) env->SetByteArrayRegion(bytes,0,result.size(),reinterpret_cast<const jbyte*>(result.data()));
        return bytes;
    } catch(const std::length_error &) {
        // Empty byte array signals overflow. Null remains a general failure.
        return env->NewByteArray(0);
    } catch(...) {return nullptr;}
}
#endif
