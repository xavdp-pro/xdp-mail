// One local ONNX session per draft. Input contains token IDs, -1 and word starts.
#include "onnxruntime_cxx_api.h"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <sstream>
#include <vector>

int main(int argc, char **argv) try {
    if (argc != 2) return 2;
    Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "proof");
    Ort::SessionOptions options;
    options.SetIntraOpNumThreads(2);
    options.SetInterOpNumThreads(1);
    Ort::Session session(env, argv[1], options);
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    const char* inputs[] = {"input_ids", "attention_mask"};
    const char* outputs[] = {"logits_labels", "logits_d"};
    std::string line;
    while (std::getline(std::cin,line)) {
        if (line.size()>8192) return 3;
        std::istringstream input(line);
        std::vector<int64_t> ids, starts;
        int64_t n;
        while (input>>n && n!=-1) {
            if (n<0 || n>=31002) return 3;
            ids.push_back(n);
        }
        while (input>>n) starts.push_back(n);
        if (!input.eof() || ids.size()<3 || ids.size()>256 || starts.empty() || starts.size()>ids.size()-2) return 3;
        std::vector<int64_t> mask(ids.size(),1);
        int64_t shape[]={1,static_cast<int64_t>(ids.size())};
        Ort::Value data[]={
            Ort::Value::CreateTensor<int64_t>(memory,ids.data(),ids.size(),shape,2),
            Ort::Value::CreateTensor<int64_t>(memory,mask.data(),mask.size(),shape,2)
        };
        auto out=session.Run(Ort::RunOptions{nullptr},inputs,data,2,outputs,2);
        auto dims=out[0].GetTensorTypeAndShapeInfo().GetShape();
        auto detection=out[1].GetTensorTypeAndShapeInfo().GetShape();
        if (dims.size()!=3 || dims[0]!=1 || dims[1]!=shape[1] || dims[2]<1 ||
            detection!=std::vector<int64_t>{1,shape[1],2}) return 4;
        const auto labels=out[0].GetTensorData<float>(), d=out[1].GetTensorData<float>();
        bool edit=false;
        std::vector<int> tags;
        for (auto i: starts) {
            if (i<1 || i>=shape[1]-1) return 3;
            if (d[2*i+1]-d[2*i]>=std::log(4.0)) edit=true;
            const auto p=labels+dims[2]*i;
            int best=std::max_element(p,p+dims[2])-p;
            double sum=0;
            if (best) for (int k=0;k<dims[2];++k) sum+=std::exp(double(p[k]-p[best]));
            tags.push_back(sum<=1.25 ? best : 0);
        }
        for (size_t i=0;i<tags.size();++i) std::cout<<(i?" ":"")<<(edit?tags[i]:0);
        std::cout<<std::endl;
    }
    return 0;
} catch (...) { return 5; }
