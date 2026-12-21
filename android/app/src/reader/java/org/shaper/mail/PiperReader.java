package org.shaper.mail;

import ai.onnxruntime.*;
import com.github.csukuangfj.piper.phonemize.PiperPhonemizeKt;
import com.github.csukuangfj.piper.phonemize.PiperPhonemizeResult;
import java.io.*;
import java.util.*;
import org.json.*;

final class PiperReader implements AutoCloseable {
    interface Output { void play(float[] audio) throws Exception; }
    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession engine;
    private final String language;
    private final Map<Integer,Integer> ids = new HashMap<>();
    private final float[] scales;
    private final boolean multi;

    PiperReader(File file, InputStream config, android.content.Context context) throws Exception {
        this(file,config,PiperPhonemizeKt.piperPhonemizeInitialize(context));
    }

    PiperReader(File file, InputStream config, int rate) throws Exception {
        JSONObject c;
        try (Scanner sc = new Scanner(config, "UTF-8").useDelimiter("\\A")) {
            c = new JSONObject(sc.next());
        }
        language = c.getJSONObject("espeak").getString("voice");
        multi = c.getInt("num_speakers") > 1;
        JSONObject inf = c.getJSONObject("inference");
        scales = new float[]{(float)inf.getDouble("noise_scale"),1f,(float)inf.getDouble("noise_w")};
        JSONObject map = c.getJSONObject("phoneme_id_map");
        for (Iterator<String> it=map.keys();it.hasNext();) {
            String symbol=it.next();
            ids.put(symbol.codePointAt(0),map.getJSONArray(symbol).getInt(0));
        }
        if (rate<=0) throw new IOException("Phonemizer unavailable");
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            options.setIntraOpNumThreads(3);
            options.setInterOpNumThreads(1);
            options.setMemoryPatternOptimization(false);
            options.setCPUArenaAllocator(false);
            engine=env.createSession(file.getAbsolutePath(),options);
        }
    }

    void speak(String text, Output output) throws Exception {
        PiperPhonemizeResult p=PiperPhonemizeKt.piperPhonemizeText(text,language);
        if (p==null) throw new IOException("Phonemization failed");
        try {
            for(int i=0;i<p.getNumSentences();i++){
                int[] symbols=p.getPhonemes(i);
                // Bound the tensor even if a number or abbreviation expands unusually far.
                for (int first=0;first<symbols.length;first+=180) {
                    int last=Math.min(first+180,symbols.length);
                    long[] input=new long[2*(last-first)+2];
                    int n=0;
                    input[n++]=ids.get((int)'^');
                    for(int j=first;j<last;j++){
                        Integer id=ids.get(symbols[j]);
                        if(id!=null){input[n++]=id;input[n++]=ids.get((int)'_');}
                    }
                    if(n==1)continue;
                    input[n++]=ids.get((int)'$');
                    output.play(infer(Arrays.copyOf(input,n)));
                }
            }
        } finally { p.close(); }
    }

    private float[] infer(long[] tokens) throws Exception {
        Map<String,OnnxTensor> inputs=new HashMap<>();
        try {
            inputs.put("input",OnnxTensor.createTensor(env,new long[][]{tokens}));
            inputs.put("input_lengths",OnnxTensor.createTensor(env,new long[]{tokens.length}));
            inputs.put("scales",OnnxTensor.createTensor(env,scales));
            if(multi)inputs.put("sid",OnnxTensor.createTensor(env,new long[]{1}));
            try(OrtSession.Result result=engine.run(inputs)){
                java.nio.FloatBuffer buffer=((OnnxTensor)result.get(0)).getFloatBuffer();
                float[] pcm=new float[buffer.remaining()];
                buffer.get(pcm);
                return pcm;
            }
        } finally { for(OnnxTensor t:inputs.values())t.close(); }
    }

    public void close() throws OrtException {engine.close();}
}
