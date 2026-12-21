package org.shaper.mail;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class SpeechStreamTest {
    private static void require(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    public static void main(String[] args) throws Exception {
        String text = "Bonjour Camille. Hello again! ¿Cómo estás? " + "🙂".repeat(80);
        List<String> parts = new ArrayList<>();
        List<Integer> heard = new ArrayList<>();
        CountDownLatch playing = new CountDownLatch(1);
        CountDownLatch second = new CountDownLatch(1);
        SpeechStream.run(text, (part, sink) -> {
            require(!Character.isHighSurrogate(part.charAt(part.length()-1)));
            parts.add(part);
            if (parts.size() == 2) {
                require(playing.await(2, TimeUnit.SECONDS));
                second.countDown();
            }
            sink.write(new float[]{parts.size()});
        }, pcm -> {
            playing.countDown();
            require(second.await(2, TimeUnit.SECONDS));
            heard.add((int)pcm[0]);
        }, () -> {});
        require(String.join("",parts).replace(" ","").equals(text.replace(" ","")));
        require(heard.size()==parts.size());
        for(int i=0;i<heard.size();i++) require(heard.get(i)==i+1);
        try {
            SpeechStream.run(text.repeat(5), (part,sink)->sink.write(new float[1]),
                pcm->{throw new IOException("sink");}, ()->{});
            throw new AssertionError();
        } catch(IOException expected) {require("sink".equals(expected.getMessage()));}
        AtomicBoolean stopped = new AtomicBoolean();
        try {
            SpeechStream.run(text.repeat(5), (part,sink)->sink.write(new float[1]),
                pcm->require(!stopped.getAndSet(true)),
                ()->{if(stopped.get())throw new InterruptedException();});
            throw new AssertionError();
        } catch(InterruptedException expected) {require(stopped.get());}
        System.out.println("Speech stream tests passed");
    }
}
