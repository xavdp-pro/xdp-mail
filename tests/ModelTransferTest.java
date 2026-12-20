package org.shaper.mail;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicBoolean;

class ModelTransferTest {
    static final String HASH = "bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721";
    static final AtomicBoolean cancel = new AtomicBoolean();
    static URL SRC;
    static File part, target;
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    static class Response extends HttpURLConnection {
        final String body, header;
        final int code;
        boolean closed;
        Response(int code,String body,String header) {
            super(SRC); this.code=code; this.body=body; this.header=header;
        }
        public void connect() {}
        public void disconnect() { closed=true; }
        public boolean usingProxy() { return false; }
        public int getResponseCode() { return code; }
        public long getContentLengthLong() { return -1; }
        public String getHeaderField(String key) { return header; }
        public InputStream getInputStream() { return new ByteArrayInputStream(body.getBytes()); }
    }
    static boolean install(ModelTransfer.Connection source) throws Exception {
        return new ModelTransfer(source).install(SRC,part,target,6,HASH,cancel,(n,s)->check(n<=6));
    }
    static void fails(Response response) throws Exception {
        try { install(url->response); throw new AssertionError("Unexpected installation"); }
        catch (IOException expected) { check(response.closed); }
        check(Files.readString(target.toPath()).equals("old"));
    }
    public static void main(String[] args) throws Exception {
        SRC=URI.create("https://example.test/model").toURL();
        Path dir=Files.createTempDirectory("mail-test");
        part=dir.resolve("model.part").toFile();
        target=dir.resolve("model").toFile();
        try {
            Files.writeString(target.toPath(),"old");
            fails(new Response(200,"abc",null));
            check(ModelTransfer.remaining(part,6)==3);
            fails(new Response(206,"def","bytes 0-2/6"));
            fails(new Response(503,"",null));
            fails(new Response(302,"","http://example.test/file"));
            check(Files.readString(part.toPath()).equals("abc"));
            Response redirect=new Response(302,"","/cdn");
            Response range=new Response(206,"def","bytes 3-5/6");
            check(install(url->url==SRC?redirect:range));
            for (Response r:new Response[]{redirect,range}) {
                check(r.closed && "bytes=3-".equals(r.getRequestProperty("Range")));
                check("identity".equals(r.getRequestProperty("Accept-Encoding")));
            }
            check(!part.exists() && Files.readString(target.toPath()).equals("abcdef"));
            Files.writeString(target.toPath(),"old");
            Files.writeString(part.toPath(),"bad");
            fails(new Response(206,"def","bytes 3-5/6"));
            check(!part.exists());
            fails(new Response(200,"abcdefg",null));
            Files.writeString(part.toPath(),"abc");
            check(install(url->new Response(200,"abcdef",null)));
            check(!part.exists() && Files.readString(target.toPath()).equals("abcdef"));
            Files.writeString(part.toPath(),"abcdef");
            check(install(url->{throw new AssertionError("Unnecessary request");}));
            Files.writeString(part.toPath(),"abc");
            check(!new ModelTransfer(url->new Response(206,"def","bytes 3-5/6"))
                .install(SRC,part,target,6,HASH,cancel,(n,s)->cancel.set(true)));
            check(!part.exists() && Files.readString(target.toPath()).equals("abcdef"));
            cancel.set(false);
            for (String value : new String[]{"abc","abcdefg","abcdeX"}) {
                Files.writeString(part.toPath(),value);
                check(ModelTransfer.complete(part,6)==(value.length()==6));
                try {
                    ModelTransfer.finish(part,target,6,HASH,cancel);
                    throw new AssertionError("Invalid local installation");
                } catch (IOException expected) {
                    check(Files.readString(target.toPath()).equals("abcdef"));
                    if(value.length()==6) check(!part.exists());
                    else check(Files.readString(part.toPath()).equals(value));
                }
            }
            Files.writeString(target.toPath(),"old");
            Files.writeString(part.toPath(),"abcdef");
            check(!ModelTransfer.finish(part,target,6,HASH,new AtomicBoolean(true)));
            check(ModelTransfer.complete(part,6) && Files.readString(target.toPath()).equals("old"));
            check(ModelTransfer.finish(part,target,6,HASH,cancel));
            check(!part.exists() && Files.readString(target.toPath()).equals("abcdef"));
            ModelTransfer.Checks checks = new ModelTransfer.Checks();
            check(checks.status(part,6).equals("missing"));
            check(checks.status(target,6).equals("unchecked"));
            check(checks.check(target,6,HASH));
            check(checks.status(target,6).equals("verified"));
            long stamp=target.lastModified();
            Files.writeString(target.toPath(),"abcdeX");
            check(target.setLastModified(stamp));
            check(!checks.check(target,6,HASH));
            check(checks.status(target,6).equals("damaged"));
            check(Files.readString(target.toPath()).equals("abcdeX"));
            check(install(url->new Response(200,"abcdef",null)));
            checks.installed(target);
            check(checks.status(target,6).equals("verified"));
            check(target.setLastModified(stamp+10000));
            check(checks.status(target,6).equals("unchecked"));
            Files.writeString(target.toPath(),"abc");
            check(checks.status(target,6).equals("damaged"));
            checks.forget(target);
            check(target.delete());
            check(checks.status(target,6).equals("missing"));
            System.out.println("Model transfer scenarios passed");
        } finally {
            Files.deleteIfExists(target.toPath()); Files.deleteIfExists(part.toPath()); Files.delete(dir);
        }
    }
}
