package org.shaper.mail;

import ai.onnxruntime.*;
import com.getcapacitor.JSArray;
import java.io.File;
import java.util.Arrays;
import java.util.HashMap;

// Accessed exclusively on LocalAiPlugin's single worker.
final class Proofbird {
    private OrtSession session;
    private String loadedId;

    boolean matches(String id) { return id.equals(loadedId); }

    void close() {
        if (session != null) {
            try { session.close(); } catch (OrtException ignored) {}
            session = null;
            loadedId = null;
        }
    }

    JSArray run(String modelId, File file, JSArray ids, JSArray starts) throws Exception {
        if (ids == null || starts == null || ids.length()<3 || ids.length()>256 || starts.length()>ids.length())
            throw new IllegalArgumentException("Séquence invalide");
        int n = ids.length();
        long[][] tokens = new long[1][n], mask = new long[1][n];
        Arrays.fill(mask[0],1);
        for (int i=0;i<n;i++) {
            int id = ids.getInt(i);
            if (id<0 || id>=ModelPolicy.vocabularySize(modelId)) throw new IllegalArgumentException("Indice invalide");
            tokens[0][i]=id;
        }
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        if (!matches(modelId)) close();
        if (session == null) {
            try (OrtSession.SessionOptions opts = new OrtSession.SessionOptions()) {
                opts.setIntraOpNumThreads(4);
                opts.setInterOpNumThreads(1);
                // Keep weight prepacking but avoid retaining an oversized CPU allocation arena.
                opts.setCPUArenaAllocator(false);
                session = env.createSession(file.getAbsolutePath(),opts);
                loadedId = modelId;
            }
        }
        try (OnnxTensor input=OnnxTensor.createTensor(env,tokens);
             OnnxTensor attention=OnnxTensor.createTensor(env,mask)) {
            HashMap<String,OnnxTensor> inputs = new HashMap<>();
            inputs.put("input_ids",input);
            inputs.put("attention_mask",attention);
            try (OrtSession.Result output=session.run(inputs)) {
                float[][] logits=((float[][][])output.get("logits_labels").get().getValue())[0];
                float[][] errors=((float[][][])output.get("logits_d").get().getValue())[0];
                JSArray tags = new JSArray();
                // Require a word with an error probability of at least 0.8 before applying any tags.
                boolean edit=false;
                for (int i=0;i<starts.length();i++) {
                    int pos=starts.getInt(i);
                    if (pos<1 || pos>=n-1) throw new IllegalArgumentException("Position invalide");
                    if (errors[pos][1]-errors[pos][0]>=Math.log(4)) edit=true;
                    float[] row=logits[pos];
                    int best=0;
                    for (int k=1;k<row.length;k++) if (row[k]>row[best]) best=k;
                    double sum=0;
                    if (best!=0) for(float x:row) sum+=Math.exp(x-row[best]);
                    // The best logit has unit weight after rescaling, so its probability is 1 / sum.
                    tags.put(sum<=1.25 ? best : 0);
                }
                return edit ? tags : new JSArray();
            }
        }
    }
}
