package org.shaper.mail;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.concurrent.*;

/** Only the test transport maps the synthetic HTTPS URL to a loopback socket. */
public final class ModelSocketTest {
    private static void respond(ServerSocket server, String body, CountDownLatch release) throws Exception {
        try (Socket client = server.accept()) {
            client.setSoTimeout(5000);
            BufferedReader headers = new BufferedReader(new InputStreamReader(client.getInputStream()));
            while (!headers.readLine().isEmpty()) { /* Consume the request. */ }
            OutputStream out = client.getOutputStream();
            out.write(("HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n" + body)
                    .getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            out.flush();
            if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("Server timed out");
        }
    }

    private static ModelTransfer transport(ServerSocket server) throws Exception {
        URL local = URI.create("http://127.0.0.1:" + server.getLocalPort() + "/test").toURL();
        return new ModelTransfer(u -> (HttpURLConnection) local.openConnection(Proxy.NO_PROXY));
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("mail-socket-");
        File part = dir.resolve("model.part").toFile(), target = dir.resolve("model").toFile();
        URL source = URI.create("https://example.test/test").toURL();
        String hash = ModelStopTest.HASH;
        Files.writeString(target.toPath(), "original");
        ExecutorService pool = Executors.newFixedThreadPool(3);
        CountDownLatch reading = new CountDownLatch(1), release = new CountDownLatch(1);
        InetAddress local = InetAddress.getByName("127.0.0.1");
        try (ServerSocket slow = new ServerSocket(0, 1, local);
             ServerSocket fast = new ServerSocket(0, 1, local)) {
            ModelTransfer.Cancellation stop = new ModelTransfer.Cancellation();
            Future<?> peer = pool.submit(() -> { respond(slow, "x", release); return null; });
            Future<Boolean> job = pool.submit(() -> transport(slow).install(source, part, target,
                    6, hash, stop, (n, speed) -> reading.countDown()));
            if (!reading.await(3, TimeUnit.SECONDS)) throw new AssertionError("No data");
            Thread.sleep(100);
            long start = System.nanoTime();
            if (!stop.request() || job.get(1, TimeUnit.SECONDS) || part.exists()
                    || !"original".equals(Files.readString(target.toPath())))
                throw new AssertionError("Cancelled download replaced the model");
            System.out.println("Socket cancellation to install return (ms): " + (System.nanoTime()-start)/1e6);
            Future<?> second = pool.submit(() -> { respond(fast, "abcdef", new CountDownLatch(0)); return null; });
            if (!transport(fast).install(source, part, target, 6, hash,
                    new ModelTransfer.Cancellation(), (n, speed) -> {})) throw new AssertionError("Retry failed");
            second.get(2, TimeUnit.SECONDS);
            release.countDown();
            peer.get(2, TimeUnit.SECONDS);
            if (part.exists() || !ModelTransfer.verified(target, 6, hash)) throw new AssertionError("Corruption");
        } finally {
            release.countDown();
            pool.shutdownNow();
            Files.deleteIfExists(part.toPath());
            Files.deleteIfExists(target.toPath());
            Files.delete(dir);
        }
    }
}
