package org.shaper.mail;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.Base64;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.sun.mail.imap.IMAPFolder;
import com.sun.mail.imap.IMAPStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.activation.DataHandler;
import javax.mail.Address;
import javax.mail.BodyPart;
import javax.mail.FetchProfile;
import javax.mail.Flags;
import javax.mail.Folder;
import javax.mail.Message;
import javax.mail.Multipart;
import javax.mail.Part;
import javax.mail.Session;
import javax.mail.Transport;
import javax.mail.UIDFolder;
import javax.mail.internet.InternetAddress;
import javax.mail.internet.MimeBodyPart;
import javax.mail.internet.MimeMessage;
import javax.mail.internet.MimeMultipart;
import javax.mail.util.ByteArrayDataSource;

/**
 * On-device mail engine: IMAP sync, SQLite cache, SMTP send.
 * Credentials live only in Android Keystore-backed EncryptedSharedPreferences.
 * IMAP and SMTP connect to the mail provider. Discovery can also query DNS and autoconfiguration services.
 */
@CapacitorPlugin(name = "MailEngine")
public class MailEnginePlugin extends Plugin {

    private static final int SYNC_WINDOW = 60;
    private static final int BODY_PREFETCH = 15;
    private static final int TARGET_BODY_PREFETCH = 4;
    private static final int MAX_BODY = 400_000;

    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    // Syncs are serialized on their own executor so long IMAP syncs never starve UI reads (open message, list).
    private final ExecutorService syncPool = Executors.newSingleThreadExecutor();
    private final ConcurrentHashMap<String, Object> accountLocks = new ConcurrentHashMap<>();
    private DbHelper dbHelper;
    private SharedPreferences secrets;

    @Override
    public void load() {
        dbHelper = new DbHelper(getContext());
        try {
            MasterKey key = new MasterKey.Builder(getContext()).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            secrets = EncryptedSharedPreferences.create(getContext(), "mail_secrets", key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            throw new RuntimeException("Keystore unavailable: " + e.getMessage(), e);
        }
    }

    // ---------------------------------------------------------------- helpers

    private interface Job { JSObject run() throws Exception; }

    private void async(PluginCall call, Job job) {
        asyncOn(pool, call, job);
    }

    private void asyncOn(ExecutorService exec, PluginCall call, Job job) {
        exec.execute(() -> {
            try {
                JSObject res = job.run();
                if (res == null) res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                call.reject(msg, e);
            }
        });
    }

    private Object lockFor(String email) {
        return accountLocks.computeIfAbsent(email, k -> new Object());
    }

    private static String nowIso() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }

    private static String iso(Date d) {
        if (d == null) d = new Date();
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(d);
    }

    private static String norm(String s) { return s == null ? "" : s.trim(); }
    private static long longArg(PluginCall call, String key) { return call.getData().optLong(key, 0L); }

    private JSObject accountRow(String email) {
        try (Cursor c = dbHelper.getReadableDatabase().rawQuery("SELECT * FROM accounts WHERE email = ?", new String[]{email})) {
            if (!c.moveToFirst()) return null;
            return rowToJs(c);
        }
    }

    private static JSObject rowToJs(Cursor c) {
        JSObject o = new JSObject();
        for (int i = 0; i < c.getColumnCount(); i++) {
            String n = c.getColumnName(i);
            switch (c.getType(i)) {
                case Cursor.FIELD_TYPE_INTEGER: o.put(n, c.getLong(i)); break;
                case Cursor.FIELD_TYPE_NULL: o.put(n, ""); break;
                default: o.put(n, c.getString(i));
            }
        }
        return o;
    }

    private Properties imapProps(JSObject a) {
        Properties p = new Properties();
        boolean ssl = a.getInteger("imap_secure", 1) == 1;
        String proto = ssl ? "imaps" : "imap";
        p.put("mail.store.protocol", proto);
        p.put("mail." + proto + ".host", a.getString("imap_host"));
        p.put("mail." + proto + ".port", String.valueOf(a.getInteger("imap_port", 993)));
        p.put("mail." + proto + ".connectiontimeout", "12000");
        p.put("mail." + proto + ".timeout", "25000");
        p.put("mail." + proto + ".ssl.checkserveridentity", "true");
        if (!ssl) p.put("mail.imap.starttls.required", "true");
        return p;
    }

    private IMAPStore openStore(JSObject a) throws Exception {
        String email = a.getString("email");
        String pass = secrets.getString("imap:" + email, "");
        if (pass.isEmpty()) throw new Exception("Mot de passe IMAP manquant pour " + email);
        Session s = Session.getInstance(imapProps(a));
        IMAPStore store = (IMAPStore) s.getStore(a.getInteger("imap_secure", 1) == 1 ? "imaps" : "imap");
        String user = norm(a.getString("imap_user"));
        store.connect(a.getString("imap_host"), a.getInteger("imap_port", 993), user.isEmpty() ? email : user, pass);
        return store;
    }

    private static String classify(Folder f) {
        String p = f.getFullName().toLowerCase(Locale.ROOT);
        String attrs = "";
        if (f instanceof IMAPFolder) {
            try { attrs = String.join(" ", ((IMAPFolder) f).getAttributes()).toLowerCase(Locale.ROOT); } catch (Exception ignored) { }
        }
        if (p.equals("inbox")) return "inbox";
        if (attrs.contains("\\sent") || p.endsWith(".sent") || p.equals("sent") || p.contains("envoy") || p.contains("sent items")) return "sent";
        if (attrs.contains("\\trash") || p.endsWith(".trash") || p.equals("trash") || p.contains("corbeille") || p.contains("deleted")) return "trash";
        if (attrs.contains("\\archive") || p.endsWith(".archive") || p.equals("archive") || p.contains("all mail")) return "archive";
        if (attrs.contains("\\drafts") || p.endsWith(".drafts") || p.equals("drafts") || p.contains("brouillon")) return "drafts";
        if (attrs.contains("\\junk") || p.endsWith(".junk") || p.endsWith(".spam") || p.equals("spam") || p.equals("junk")) return "spam";
        return "";
    }

    private static String friendly(String path) {
        String n = path.replaceFirst("(?i)^INBOX\\.", "").replaceFirst("(?i)^\\[Gmail\\]/", "");
        return n.isEmpty() ? path : n;
    }

    private static JSONArray addrJson(Address[] list) {
        JSONArray arr = new JSONArray();
        if (list == null) return arr;
        for (Address ad : list) {
            try {
                JSONObject o = new JSONObject();
                if (ad instanceof InternetAddress) {
                    InternetAddress ia = (InternetAddress) ad;
                    o.put("name", ia.getPersonal() == null ? "" : ia.getPersonal());
                    o.put("address", ia.getAddress() == null ? "" : ia.getAddress().toLowerCase(Locale.ROOT));
                } else {
                    o.put("name", "");
                    o.put("address", ad.toString());
                }
                arr.put(o);
            } catch (Exception ignored) { }
        }
        return arr;
    }

    /** Recursively extract text/html bodies and attachment metadata. */
    private static class Body {
        StringBuilder text = new StringBuilder();
        StringBuilder html = new StringBuilder();
        JSONArray atts = new JSONArray();
        List<Part> attParts = new ArrayList<>();
    }

    private static void walk(Part p, Body b) throws Exception {
        String disp = p.getDisposition();
        boolean isAtt = Part.ATTACHMENT.equalsIgnoreCase(disp) || (p.getFileName() != null && !p.isMimeType("text/*"));
        if (isAtt) {
            JSONObject o = new JSONObject();
            o.put("index", b.attParts.size());
            o.put("filename", p.getFileName() != null ? p.getFileName() : "piece-jointe-" + (b.attParts.size() + 1));
            o.put("contentType", p.getContentType() != null ? p.getContentType().split(";")[0].trim() : "application/octet-stream");
            o.put("size", Math.max(0, p.getSize()));
            b.atts.put(o);
            b.attParts.add(p);
            return;
        }
        if (p.isMimeType("text/plain") && b.text.length() < MAX_BODY) {
            Object c = p.getContent();
            if (c instanceof String) b.text.append((String) c);
        } else if (p.isMimeType("text/html") && b.html.length() < MAX_BODY) {
            Object c = p.getContent();
            if (c instanceof String) b.html.append((String) c);
        } else if (p.isMimeType("multipart/*")) {
            Multipart mp = (Multipart) p.getContent();
            for (int i = 0; i < mp.getCount(); i++) walk(mp.getBodyPart(i), b);
        } else if (p.isMimeType("message/rfc822")) {
            Object c = p.getContent();
            if (c instanceof Part) walk((Part) c, b);
        }
    }

    private static String snippet(String text, String html) {
        String src = text != null && !text.isEmpty() ? text : (html == null ? "" : html.replaceAll("(?is)<(style|script)[^>]*>.*?</\\1>", " ").replaceAll("<[^>]+>", " "));
        src = src.replace("&nbsp;", " ").replaceAll("\\s+", " ").trim();
        return src.length() > 180 ? src.substring(0, 180) + "…" : src;
    }

    private static String clip(String s) {
        if (s == null) return "";
        return s.length() > MAX_BODY ? s.substring(0, MAX_BODY) : s;
    }

    // ------------------------------------------------------------- accounts

    @PluginMethod
    public void listAccounts(PluginCall call) {
        async(call, () -> {
            SQLiteDatabase db = dbHelper.getReadableDatabase();
            JSArray arr = new JSArray();
            try (Cursor c = db.rawQuery("SELECT * FROM accounts ORDER BY created_at ASC", null)) {
                while (c.moveToNext()) {
                    JSObject a = rowToJs(c);
                    int unread = 0;
                    try (Cursor u = db.rawQuery("SELECT unread FROM folders WHERE mailbox = ? AND UPPER(path) = 'INBOX'", new String[]{a.getString("email")})) {
                        if (u.moveToFirst()) unread = u.getInt(0);
                    }
                    a.put("unread", unread);
                    a.put("imap_secure", a.getInteger("imap_secure", 1) == 1);
                    a.put("smtp_secure", a.getInteger("smtp_secure", 1) == 1);
                    a.put("enabled", a.getInteger("enabled", 1) == 1);
                    arr.put(a);
                }
            }
            JSObject r = new JSObject();
            r.put("mailboxes", arr);
            return r;
        });
    }

    @PluginMethod
    public void saveAccount(PluginCall call) {
        async(call, () -> {
            JSObject b = call.getData();
            String email = norm(b.getString("email")).toLowerCase(Locale.ROOT);
            if (!email.contains("@")) throw new Exception("Adresse email invalide");
            String imapHost = norm(b.getString("imap_host"));
            if (imapHost.isEmpty()) throw new Exception("Serveur IMAP requis");
            JSObject cur = accountRow(email);
            String imapPass = norm(b.getString("imap_pass"));
            String smtpPass = norm(b.getString("smtp_pass"));
            if (cur == null && imapPass.isEmpty()) throw new Exception("Mot de passe requis");
            String imapUser = norm(b.getString("imap_user"));
            if (imapUser.isEmpty()) imapUser = email;
            String smtpUser = norm(b.getString("smtp_user"));
            if (smtpUser.isEmpty()) smtpUser = imapUser;
            String label = norm(b.getString("label"));
            if (label.isEmpty()) label = email;

            ContentValues v = new ContentValues();
            v.put("email", email);
            v.put("label", label);
            v.put("imap_host", imapHost);
            v.put("imap_port", b.getInteger("imap_port", 993));
            v.put("imap_secure", Boolean.FALSE.equals(b.getBool("imap_secure")) ? 0 : 1);
            v.put("imap_user", imapUser);
            v.put("smtp_host", norm(b.getString("smtp_host")).isEmpty() ? imapHost : norm(b.getString("smtp_host")));
            v.put("smtp_port", b.getInteger("smtp_port", 465));
            v.put("smtp_secure", Boolean.FALSE.equals(b.getBool("smtp_secure")) ? 0 : 1);
            v.put("smtp_user", smtpUser);
            v.put("sent_folder", b.getString("sent_folder", "INBOX.Sent"));
            v.put("trash_folder", b.getString("trash_folder", "INBOX.Trash"));
            v.put("archive_folder", b.getString("archive_folder", "INBOX.Archive"));
            v.put("signature_html", b.getString("signature_html", ""));
            v.put("enabled", Boolean.FALSE.equals(b.getBool("enabled")) ? 0 : 1);
            v.put("last_sync_at", cur != null ? cur.getString("last_sync_at") : "");
            v.put("last_sync_error", "");
            v.put("created_at", cur != null ? cur.getString("created_at") : nowIso());
            dbHelper.getWritableDatabase().insertWithOnConflict("accounts", null, v, SQLiteDatabase.CONFLICT_REPLACE);

            SharedPreferences.Editor ed = secrets.edit();
            if (!imapPass.isEmpty()) {
                ed.putString("imap:" + email, imapPass);
                ed.putString("smtp:" + email, smtpPass.isEmpty() ? imapPass : smtpPass);
            } else if (!smtpPass.isEmpty()) {
                ed.putString("smtp:" + email, smtpPass);
            }
            ed.apply();
            JSObject r = new JSObject();
            r.put("email", email);
            return r;
        });
    }

    @PluginMethod
    public void deleteAccount(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            SQLiteDatabase db = dbHelper.getWritableDatabase();
            db.delete("accounts", "email = ?", new String[]{email});
            db.delete("folders", "mailbox = ?", new String[]{email});
            db.delete("messages", "mailbox = ?", new String[]{email});
            secrets.edit().remove("imap:" + email).remove("smtp:" + email).apply();
            return null;
        });
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        async(call, () -> {
            ContentValues v = new ContentValues();
            v.put("enabled", Boolean.TRUE.equals(call.getBoolean("enabled")) ? 1 : 0);
            dbHelper.getWritableDatabase().update("accounts", v, "email = ?", new String[]{norm(call.getString("email")).toLowerCase(Locale.ROOT)});
            return null;
        });
    }

    private static boolean probeTcp(String host, int port) {
        try (java.net.Socket sock = new java.net.Socket()) {
            sock.connect(new java.net.InetSocketAddress(host, port), 2500);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static String fetchXmlText(String urlStr) {
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL(urlStr).openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(3000);
            c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                int n;
                while ((n = in.read(buf)) > 0 && out.size() < 65536) out.write(buf, 0, n);
                return out.toString("UTF-8");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String xmlTag(String block, String tag) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("<" + tag + "[^>]*>([^<]+)</" + tag + ">", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(block);
        return m.find() ? m.group(1).trim() : "";
    }

    private static JSObject parseAutoconfigXml(String xml, String source) {
        if (xml == null || !xml.contains("incomingServer")) return null;
        java.util.regex.Matcher im = java.util.regex.Pattern.compile("<incomingServer[^>]*type=[\"']imap[\"'][^>]*>([\\s\\S]*?)</incomingServer>", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(xml);
        if (!im.find()) return null;
        String ib = im.group(1);
        String imapHost = xmlTag(ib, "hostname");
        if (imapHost.isEmpty()) return null;
        int imapPort = 993;
        try { imapPort = Integer.parseInt(xmlTag(ib, "port")); } catch (Exception ignored) {}
        String imapSock = xmlTag(ib, "socketType").toUpperCase(Locale.ROOT);
        boolean imapSecure = !"STARTTLS".equals(imapSock) && imapPort != 143;

        String smtpHost = imapHost;
        int smtpPort = 465;
        boolean smtpSecure = true;
        java.util.regex.Matcher sm = java.util.regex.Pattern.compile("<outgoingServer[^>]*type=[\"']smtp[\"'][^>]*>([\\s\\S]*?)</outgoingServer>", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(xml);
        if (sm.find()) {
            String sb = sm.group(1);
            String sh = xmlTag(sb, "hostname");
            if (!sh.isEmpty()) smtpHost = sh;
            try { smtpPort = Integer.parseInt(xmlTag(sb, "port")); } catch (Exception ignored) {}
            String smtpSock = xmlTag(sb, "socketType").toUpperCase(Locale.ROOT);
            smtpSecure = !"STARTTLS".equals(smtpSock) && smtpPort != 587;
        }
        JSObject r = new JSObject();
        r.put("imap_host", imapHost);
        r.put("imap_port", imapPort);
        r.put("imap_secure", imapSecure);
        r.put("smtp_host", smtpHost);
        r.put("smtp_port", smtpPort);
        r.put("smtp_secure", smtpSecure);
        r.put("source", source);
        return r;
    }

    private static String fetchJsonText(String urlStr) {
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL(urlStr).openConnection();
            c.setRequestProperty("Accept", "application/dns-json");
            c.setConnectTimeout(3000);
            c.setReadTimeout(3000);
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                int n;
                while ((n = in.read(buf)) > 0 && out.size() < 65536) out.write(buf, 0, n);
                return out.toString("UTF-8");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static List<String> resolveMxHosts(String domain) {
        List<String> hosts = new ArrayList<>();
        String[] endpoints = {
            "https://cloudflare-dns.com/dns-query?name=" + domain + "&type=MX",
            "https://dns.google/resolve?name=" + domain + "&type=MX",
        };
        for (String ep : endpoints) {
            String raw = fetchJsonText(ep);
            if (raw == null) continue;
            try {
                JSONObject obj = new JSONObject(raw);
                JSONArray ans = obj.optJSONArray("Answer");
                if (ans == null) continue;
                for (int i = 0; i < ans.length(); i++) {
                    String data = ans.optJSONObject(i).optString("data", "").trim();
                    String[] parts = data.split("\\s+");
                    String ex = (parts.length >= 2 ? parts[1] : data).toLowerCase(Locale.ROOT).replaceAll("\\.$", "");
                    if (!ex.isEmpty() && !hosts.contains(ex)) hosts.add(ex);
                }
                if (!hosts.isEmpty()) return hosts;
            } catch (Exception ignored) { }
        }
        return hosts;
    }

    private static JSObject makeDiscovered(String ih, int ip, boolean is, String sh, int sp, boolean ss, String src) {
        JSObject r = new JSObject();
        r.put("imap_host", ih);
        r.put("imap_port", ip);
        r.put("imap_secure", is);
        r.put("smtp_host", sh);
        r.put("smtp_port", sp);
        r.put("smtp_secure", ss);
        r.put("source", src);
        return r;
    }

    @PluginMethod
    public void discoverAccount(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            int at = email.indexOf('@');
            if (at <= 0 || at >= email.length() - 2) throw new Exception("Adresse email invalide");
            String domain = email.substring(at + 1);

            // 1. Autoconfig XML (domain autoconfig, .well-known, Mozilla ISPDB)
            String[][] urls = {
                {"https://autoconfig." + domain + "/mail/config-v1.1.xml", "autoconfig"},
                {"https://" + domain + "/.well-known/autoconfig/mail/config-v1.1.xml", "well-known"},
                {"https://autoconfig.thunderbird.net/v1.1/" + domain, "ispdb"},
            };
            for (String[] u : urls) {
                JSObject parsed = parseAutoconfigXml(fetchXmlText(u[0]), u[1]);
                if (parsed != null) return parsed;
            }

            // 2. DNS MX lookup via DoH (detects OVH, Google Workspace, M365, Infomaniak, Gandi, Ionos...)
            List<String> mxHosts = resolveMxHosts(domain);
            String mxJoined = String.join(" ", mxHosts);
            if (mxJoined.contains("ovh.net")) {
                return makeDiscovered("ssl0.ovh.net", 993, true, "ssl0.ovh.net", 465, true, "mx-ovh");
            }
            if (mxJoined.contains("google.com") || mxJoined.contains("googlemail.com")) {
                return makeDiscovered("imap.gmail.com", 993, true, "smtp.gmail.com", 465, true, "mx-google");
            }
            if (mxJoined.contains("protection.outlook.com")) {
                return makeDiscovered("outlook.office365.com", 993, true, "smtp.office365.com", 587, false, "mx-m365");
            }
            if (mxJoined.contains("infomaniak.ch")) {
                return makeDiscovered("mail.infomaniak.com", 993, true, "mail.infomaniak.com", 465, true, "mx-infomaniak");
            }
            if (mxJoined.contains("gandi.net")) {
                return makeDiscovered("mail.gandi.net", 993, true, "mail.gandi.net", 465, true, "mx-gandi");
            }
            if (mxJoined.contains("ionos.") || mxJoined.contains("1and1.")) {
                return makeDiscovered("imap.ionos.fr", 993, true, "smtp.ionos.fr", 465, true, "mx-ionos");
            }

            // 3. Direct TCP probe on standard IMAP/SMTP hostnames, MX hosts and ports
            List<String> imapHosts = new ArrayList<>();
            imapHosts.add("mail." + domain);
            imapHosts.add("imap." + domain);
            imapHosts.add(domain);
            for (int i = 0; i < Math.min(2, mxHosts.size()); i++) {
                if (!imapHosts.contains(mxHosts.get(i))) imapHosts.add(mxHosts.get(i));
            }
            String imapHost = null;
            int imapPort = 993;
            boolean imapSecure = true;
            for (String h : imapHosts) {
                if (probeTcp(h, 993)) { imapHost = h; imapPort = 993; imapSecure = true; break; }
                if (probeTcp(h, 143)) { imapHost = h; imapPort = 143; imapSecure = false; break; }
            }
            if (imapHost == null) {
                throw new Exception("Serveur IMAP introuvable automatiquement pour " + domain + " — utilisez le mode Avancé.");
            }
            String[] smtpHosts = {imapHost, "smtp." + domain, "mail." + domain, domain};
            String smtpHost = imapHost;
            int smtpPort = 465;
            boolean smtpSecure = true;
            for (String h : smtpHosts) {
                if (probeTcp(h, 465)) { smtpHost = h; smtpPort = 465; smtpSecure = true; break; }
                if (probeTcp(h, 587)) { smtpHost = h; smtpPort = 587; smtpSecure = false; break; }
            }
            return makeDiscovered(imapHost, imapPort, imapSecure, smtpHost, smtpPort, smtpSecure, "probe");
        });
    }

    @PluginMethod
    public void testAccount(PluginCall call) {
        async(call, () -> {
            JSObject b = call.getData();
            String email = norm(b.getString("email")).toLowerCase(Locale.ROOT);
            JSObject a = new JSObject();
            a.put("email", email);
            a.put("imap_host", norm(b.getString("imap_host")));
            a.put("imap_port", b.getInteger("imap_port", 993));
            a.put("imap_secure", Boolean.FALSE.equals(b.getBool("imap_secure")) ? 0 : 1);
            a.put("imap_user", norm(b.getString("imap_user")).isEmpty() ? email : norm(b.getString("imap_user")));
            String pass = norm(b.getString("imap_pass"));
            if (pass.isEmpty()) pass = secrets.getString("imap:" + email, "");
            if (pass.isEmpty()) throw new Exception("Mot de passe requis pour le test");

            Session s = Session.getInstance(imapProps(a));
            IMAPStore store = (IMAPStore) s.getStore(a.getInteger("imap_secure", 1) == 1 ? "imaps" : "imap");
            store.connect(a.getString("imap_host"), a.getInteger("imap_port", 993), a.getString("imap_user"), pass);
            int count = store.getDefaultFolder().list("*").length;
            store.close();

            String smtpPass = norm(b.getString("smtp_pass"));
            if (smtpPass.isEmpty()) smtpPass = pass;
            String smtpUser = norm(b.getString("smtp_user"));
            if (smtpUser.isEmpty()) smtpUser = a.getString("imap_user");
            String smtpHost = norm(b.getString("smtp_host")).isEmpty() ? a.getString("imap_host") : norm(b.getString("smtp_host"));
            boolean smtpSsl = !Boolean.FALSE.equals(b.getBool("smtp_secure"));
            Session ss = Session.getInstance(smtpProps(smtpHost, b.getInteger("smtp_port", 465), smtpSsl));
            Transport t = ss.getTransport(smtpSsl ? "smtps" : "smtp");
            t.connect(smtpHost, b.getInteger("smtp_port", 465), smtpUser, smtpPass);
            t.close();

            JSObject r = new JSObject();
            r.put("folders_detected", count);
            return r;
        });
    }

    private static Properties smtpProps(String host, int port, boolean ssl) {
        Properties p = new Properties();
        String proto = ssl ? "smtps" : "smtp";
        p.put("mail.transport.protocol", proto);
        p.put("mail." + proto + ".host", host);
        p.put("mail." + proto + ".port", String.valueOf(port));
        p.put("mail." + proto + ".auth", "true");
        p.put("mail." + proto + ".connectiontimeout", "12000");
        p.put("mail." + proto + ".timeout", "25000");
        p.put("mail." + proto + ".ssl.checkserveridentity", "true");
        if (!ssl) {
            p.put("mail.smtp.starttls.enable", "true");
            p.put("mail.smtp.starttls.required", "true");
        }
        return p;
    }

    // ----------------------------------------------------------------- sync

    @PluginMethod
    public void sync(PluginCall call) {
        asyncOn(syncPool, call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String target = call.getString("folder", null);
            JSObject r = new JSObject();
            if (email.isEmpty()) {
                int okCount = 0;
                JSArray errors = new JSArray();
                try (Cursor c = dbHelper.getReadableDatabase().rawQuery("SELECT email FROM accounts WHERE enabled = 1 ORDER BY last_sync_at ASC", null)) {
                    List<String> all = new ArrayList<>();
                    while (c.moveToNext()) all.add(c.getString(0));
                    for (String e : all) {
                        try { syncAccount(e, null); okCount++; } catch (Exception ex) { errors.put(e + ": " + ex.getMessage()); }
                    }
                }
                r.put("synced", okCount);
                r.put("errors", errors);
                return r;
            }
            r.put("syncedMessages", syncAccount(email, target));
            return r;
        });
    }

    private int syncAccount(String email, String targetFolder) throws Exception {
        synchronized (lockFor(email)) {
            JSObject a = accountRow(email);
            if (a == null) throw new Exception("Boîte inconnue");
            SQLiteDatabase db = dbHelper.getWritableDatabase();
            IMAPStore store = null;
            int synced = 0;
            try {
                store = openStore(a);
                // Fast path: opening a single folder whose metadata is already cached locally.
                // Skips LIST + STATUS on every folder (dozens of IMAP round-trips on mobile networks).
                if (targetFolder != null) {
                    int cachedTotal = -1;
                    try (Cursor c = db.rawQuery("SELECT total FROM folders WHERE mailbox = ? AND path = ?", new String[]{email, targetFolder})) {
                        if (c.moveToFirst()) cachedTotal = c.getInt(0);
                    }
                    if (cachedTotal >= 0) {
                        synced += syncFolder(store, email, targetFolder, Math.max(cachedTotal, 1), TARGET_BODY_PREFETCH);
                        return synced;
                    }
                }
                Folder[] listed = store.getDefaultFolder().list("*");
                List<String[]> rows = new ArrayList<>();
                for (Folder f : listed) {
                    if ((f.getType() & Folder.HOLDS_MESSAGES) == 0) continue;
                    if (f.getFullName().toLowerCase(Locale.ROOT).startsWith("inbox.sieve")) continue;
                    int total = 0, unread = 0;
                    try { total = f.getMessageCount(); unread = f.getUnreadMessageCount(); } catch (Exception e) { continue; }
                    rows.add(new String[]{f.getFullName(), friendly(f.getFullName()), classify(f), String.valueOf(total), String.valueOf(unread)});
                }
                db.beginTransaction();
                try {
                    db.delete("folders", "mailbox = ?", new String[]{email});
                    for (String[] fr : rows) {
                        ContentValues v = new ContentValues();
                        v.put("mailbox", email);
                        v.put("path", fr[0]);
                        v.put("name", fr[1]);
                        v.put("special_use", fr[2]);
                        v.put("total", Integer.parseInt(fr[3]));
                        v.put("unread", Integer.parseInt(fr[4]));
                        db.insert("folders", null, v);
                    }
                    db.setTransactionSuccessful();
                } finally { db.endTransaction(); }

                for (String[] fr : rows) {
                    boolean isTarget = targetFolder != null && targetFolder.equals(fr[0]);
                    boolean isDefault = targetFolder == null && ("inbox".equals(fr[2]) || "sent".equals(fr[2]));
                    if (!isTarget && !isDefault) continue;
                    synced += syncFolder(store, email, fr[0], Integer.parseInt(fr[3]), BODY_PREFETCH);
                }
                ContentValues ok = new ContentValues();
                ok.put("last_sync_at", nowIso());
                ok.put("last_sync_error", "");
                db.update("accounts", ok, "email = ?", new String[]{email});
                return synced;
            } catch (Exception e) {
                ContentValues err = new ContentValues();
                err.put("last_sync_error", String.valueOf(e.getMessage()));
                db.update("accounts", err, "email = ?", new String[]{email});
                throw e;
            } finally {
                if (store != null) try { store.close(); } catch (Exception ignored) { }
            }
        }
    }

    private int syncFolder(IMAPStore store, String email, String path, int total, int bodyPrefetch) throws Exception {
        SQLiteDatabase db = dbHelper.getWritableDatabase();
        if (total == 0) {
            db.delete("messages", "mailbox = ? AND folder = ?", new String[]{email, path});
            return 0;
        }
        IMAPFolder f = (IMAPFolder) store.getFolder(path);
        f.open(Folder.READ_ONLY);
        try {
            long uidValidity = f.getUIDValidity();
            long prev = 0;
            try (Cursor c = db.rawQuery("SELECT uid_validity FROM folder_state WHERE mailbox = ? AND path = ?", new String[]{email, path})) {
                if (c.moveToFirst()) prev = c.getLong(0);
            }
            if (prev != 0 && prev != uidValidity) db.delete("messages", "mailbox = ? AND folder = ?", new String[]{email, path});
            ContentValues st = new ContentValues();
            st.put("mailbox", email);
            st.put("path", path);
            st.put("uid_validity", uidValidity);
            db.insertWithOnConflict("folder_state", null, st, SQLiteDatabase.CONFLICT_REPLACE);

            int count = f.getMessageCount();
            int start = Math.max(1, count - SYNC_WINDOW + 1);
            Message[] msgs = f.getMessages(start, count);
            FetchProfile fp = new FetchProfile();
            fp.add(FetchProfile.Item.ENVELOPE);
            fp.add(FetchProfile.Item.FLAGS);
            fp.add(FetchProfile.Item.CONTENT_INFO);
            fp.add(UIDFolder.FetchProfileItem.UID);
            f.fetch(msgs, fp);

            Set<Long> remote = new HashSet<>();
            Set<Long> local = new HashSet<>();
            try (Cursor c = db.rawQuery("SELECT uid FROM messages WHERE mailbox = ? AND folder = ?", new String[]{email, path})) {
                while (c.moveToNext()) local.add(c.getLong(0));
            }
            int inserted = 0;
            int bodies = 0;
            db.beginTransaction();
            try {
                for (int i = msgs.length - 1; i >= 0; i--) {
                    Message m = msgs[i];
                    long uid = f.getUID(m);
                    remote.add(uid);
                    boolean seen = m.isSet(Flags.Flag.SEEN);
                    String id = email + "::" + path + "::" + uid;
                    if (local.contains(uid)) {
                        ContentValues fv = new ContentValues();
                        fv.put("is_read", seen ? 1 : 0);
                        db.update("messages", fv, "id = ?", new String[]{id});
                        continue;
                    }
                    ContentValues v = new ContentValues();
                    v.put("id", id);
                    v.put("mailbox", email);
                    v.put("folder", path);
                    v.put("uid", uid);
                    String[] mid = m.getHeader("Message-ID");
                    String[] irt = m.getHeader("In-Reply-To");
                    v.put("message_id", mid != null && mid.length > 0 ? mid[0] : "");
                    v.put("in_reply_to", irt != null && irt.length > 0 ? irt[0] : "");
                    v.put("subject", m.getSubject() != null ? m.getSubject() : "(Sans objet)");
                    JSONArray from = addrJson(m.getFrom());
                    JSONObject f0 = from.length() > 0 ? from.getJSONObject(0) : new JSONObject();
                    v.put("from_name", f0.optString("name", ""));
                    v.put("from_address", f0.optString("address", ""));
                    v.put("to_json", addrJson(m.getRecipients(Message.RecipientType.TO)).toString());
                    v.put("cc_json", addrJson(m.getRecipients(Message.RecipientType.CC)).toString());
                    Date d = m.getSentDate() != null ? m.getSentDate() : m.getReceivedDate();
                    v.put("date_iso", iso(d));
                    v.put("is_read", seen ? 1 : 0);
                    boolean hasAtt = m.isMimeType("multipart/mixed");
                    v.put("has_att", hasAtt ? 1 : 0);
                    v.put("att_json", "[]");
                    v.put("snippet", "");
                    v.put("body_text", "");
                    v.put("body_html", "");
                    v.put("body_loaded", 0);
                    if (bodies < bodyPrefetch && m.getSize() < 2_000_000) {
                        try {
                            Body b = new Body();
                            walk(m, b);
                            v.put("body_text", clip(b.text.toString()));
                            v.put("body_html", clip(b.html.toString()));
                            v.put("snippet", snippet(b.text.toString(), b.html.toString()));
                            v.put("att_json", b.atts.toString());
                            v.put("has_att", b.atts.length() > 0 ? 1 : 0);
                            v.put("body_loaded", 1);
                            bodies++;
                        } catch (Exception ignored) { }
                    }
                    db.insertWithOnConflict("messages", null, v, SQLiteDatabase.CONFLICT_REPLACE);
                    inserted++;
                }
                if (!remote.isEmpty()) {
                    long minUid = Long.MAX_VALUE;
                    for (long u : remote) minUid = Math.min(minUid, u);
                    for (long u : local) {
                        if (u >= minUid && !remote.contains(u)) {
                            db.delete("messages", "id = ?", new String[]{email + "::" + path + "::" + u});
                        }
                    }
                }
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
            return inserted;
        } finally {
            try { f.close(false); } catch (Exception ignored) { }
        }
    }

    // -------------------------------------------------------------- queries

    @PluginMethod
    public void listFolders(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            JSArray arr = new JSArray();
            try (Cursor c = dbHelper.getReadableDatabase().rawQuery(
                "SELECT path, name, special_use, total, unread FROM folders WHERE mailbox = ? ORDER BY path ASC", new String[]{email})) {
                while (c.moveToNext()) {
                    JSObject o = new JSObject();
                    o.put("path", c.getString(0));
                    o.put("name", c.getString(1));
                    o.put("specialUse", c.getString(2));
                    o.put("total", c.getInt(3));
                    o.put("unread", c.getInt(4));
                    arr.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("folders", arr);
            return r;
        });
    }

    private static JSObject msgToJs(Cursor c, boolean withBody) {
        JSObject o = new JSObject();
        String email = c.getString(c.getColumnIndexOrThrow("mailbox"));
        o.put("id", c.getString(c.getColumnIndexOrThrow("id")));
        o.put("mailbox", email);
        o.put("folder", c.getString(c.getColumnIndexOrThrow("folder")));
        o.put("uid", c.getLong(c.getColumnIndexOrThrow("uid")));
        o.put("messageId", c.getString(c.getColumnIndexOrThrow("message_id")));
        o.put("inReplyTo", c.getString(c.getColumnIndexOrThrow("in_reply_to")));
        o.put("subject", c.getString(c.getColumnIndexOrThrow("subject")));
        String fn = c.getString(c.getColumnIndexOrThrow("from_name"));
        String fa = c.getString(c.getColumnIndexOrThrow("from_address"));
        o.put("from_name", fn);
        o.put("from_address", fa);
        try {
            JSArray from = new JSArray();
            JSONObject f = new JSONObject();
            f.put("name", fn);
            f.put("address", fa);
            from.put(f);
            o.put("from", from);
            o.put("to", new JSArray(c.getString(c.getColumnIndexOrThrow("to_json"))));
            o.put("cc", new JSArray(c.getString(c.getColumnIndexOrThrow("cc_json"))));
            o.put("attachments", new JSArray(c.getString(c.getColumnIndexOrThrow("att_json"))));
        } catch (Exception ignored) { }
        o.put("date", c.getString(c.getColumnIndexOrThrow("date_iso")));
        o.put("snippet", c.getString(c.getColumnIndexOrThrow("snippet")));
        o.put("read", c.getInt(c.getColumnIndexOrThrow("is_read")) == 1);
        o.put("hasAttachments", c.getInt(c.getColumnIndexOrThrow("has_att")) == 1);
        o.put("tags", new JSArray());
        if (withBody) {
            o.put("text", c.getString(c.getColumnIndexOrThrow("body_text")));
            o.put("html", c.getString(c.getColumnIndexOrThrow("body_html")));
        } else {
            o.put("text", "");
            o.put("html", "");
        }
        return o;
    }

    @PluginMethod
    public void listMessages(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String folder = call.getString("folder", "INBOX");
            int page = Math.max(1, call.getInt("page", 1));
            int pageSize = Math.min(100, Math.max(10, call.getInt("pageSize", 30)));
            String q = norm(call.getString("q", "")).toLowerCase(Locale.ROOT);
            String read = call.getString("read", "all");
            String att = call.getString("attachments", "all");
            String period = call.getString("period", "all");

            StringBuilder where = new StringBuilder("mailbox = ?");
            List<String> args = new ArrayList<>();
            args.add(email);
            if (q.isEmpty()) { where.append(" AND folder = ?"); args.add(folder); }
            else {
                where.append(" AND (LOWER(subject) LIKE ? OR LOWER(from_name) LIKE ? OR LOWER(from_address) LIKE ? OR LOWER(snippet) LIKE ? OR LOWER(to_json) LIKE ?)");
                String like = "%" + q + "%";
                for (int i = 0; i < 5; i++) args.add(like);
            }
            if ("unread".equals(read)) where.append(" AND is_read = 0");
            if ("read".equals(read)) where.append(" AND is_read = 1");
            if ("with".equals(att)) where.append(" AND has_att = 1");
            if (!"all".equals(period)) {
                long days = "today".equals(period) ? 1 : "7d".equals(period) ? 7 : 30;
                where.append(" AND date_iso >= ?");
                args.add(iso(new Date(System.currentTimeMillis() - days * 86_400_000L)));
            }
            SQLiteDatabase db = dbHelper.getReadableDatabase();
            int total;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM messages WHERE " + where, args.toArray(new String[0]))) {
                c.moveToFirst();
                total = c.getInt(0);
            }
            JSArray arr = new JSArray();
            List<String> pageArgs = new ArrayList<>(args);
            pageArgs.add(String.valueOf(pageSize));
            pageArgs.add(String.valueOf((page - 1) * pageSize));
            try (Cursor c = db.rawQuery("SELECT * FROM messages WHERE " + where + " ORDER BY date_iso DESC LIMIT ? OFFSET ?", pageArgs.toArray(new String[0]))) {
                while (c.moveToNext()) arr.put(msgToJs(c, false));
            }
            JSObject r = new JSObject();
            r.put("total", total);
            r.put("page", page);
            r.put("pageSize", pageSize);
            r.put("messages", arr);
            return r;
        });
    }

    @PluginMethod
    public void getMessage(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String folder = call.getString("folder", "INBOX");
            long uid = longArg(call, "uid");
            String id = email + "::" + folder + "::" + uid;
            SQLiteDatabase db = dbHelper.getWritableDatabase();
            boolean loaded;
            try (Cursor c = db.rawQuery("SELECT body_loaded FROM messages WHERE id = ?", new String[]{id})) {
                if (!c.moveToFirst()) throw new Exception("Message introuvable");
                loaded = c.getInt(0) == 1;
            }
            if (!loaded) {
                JSObject a = accountRow(email);
                IMAPStore store = openStore(a);
                try {
                    IMAPFolder f = (IMAPFolder) store.getFolder(folder);
                    f.open(Folder.READ_ONLY);
                    try {
                        Message m = f.getMessageByUID(uid);
                        if (m != null) {
                            Body b = new Body();
                            walk(m, b);
                            ContentValues v = new ContentValues();
                            v.put("body_text", clip(b.text.toString()));
                            v.put("body_html", clip(b.html.toString()));
                            v.put("snippet", snippet(b.text.toString(), b.html.toString()));
                            v.put("att_json", b.atts.toString());
                            v.put("has_att", b.atts.length() > 0 ? 1 : 0);
                            v.put("body_loaded", 1);
                            db.update("messages", v, "id = ?", new String[]{id});
                        }
                    } finally { f.close(false); }
                } finally { store.close(); }
            }
            JSObject r = new JSObject();
            try (Cursor c = db.rawQuery("SELECT * FROM messages WHERE id = ?", new String[]{id})) {
                c.moveToFirst();
                r.put("message", msgToJs(c, true));
            }
            return r;
        });
    }

    @PluginMethod
    public void getThread(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String id = email + "::" + call.getString("folder", "INBOX") + "::" + longArg(call, "uid");
            SQLiteDatabase db = dbHelper.getReadableDatabase();
            String subject = "";
            try (Cursor c = db.rawQuery("SELECT subject FROM messages WHERE id = ?", new String[]{id})) {
                if (c.moveToFirst()) subject = c.getString(0);
            }
            String base = subject.replaceAll("(?i)^((re|tr|fw|fwd)\\s*:\\s*)+", "").trim();
            JSArray arr = new JSArray();
            if (!base.isEmpty()) {
                try (Cursor c = db.rawQuery("SELECT * FROM messages WHERE mailbox = ? AND subject LIKE ? ORDER BY date_iso DESC LIMIT 30",
                    new String[]{email, "%" + base + "%"})) {
                    while (c.moveToNext()) arr.put(msgToJs(c, false));
                }
            }
            JSObject r = new JSObject();
            r.put("messages", arr);
            return r;
        });
    }

    @PluginMethod
    public void contacts(PluginCall call) {
        async(call, () -> {
            String q = "%" + norm(call.getString("q", "")).toLowerCase(Locale.ROOT) + "%";
            JSArray arr = new JSArray();
            try (Cursor c = dbHelper.getReadableDatabase().rawQuery(
                "SELECT from_name, from_address, COUNT(*) AS n FROM messages WHERE from_address != '' AND (LOWER(from_address) LIKE ? OR LOWER(from_name) LIKE ?) GROUP BY from_address ORDER BY n DESC LIMIT 12",
                new String[]{q, q})) {
                while (c.moveToNext()) {
                    JSObject o = new JSObject();
                    o.put("name", c.getString(0));
                    o.put("address", c.getString(1));
                    o.put("email", c.getString(1));
                    arr.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("contacts", arr);
            return r;
        });
    }

    // -------------------------------------------------------------- actions

    private long[] uidsOf(PluginCall call) throws Exception {
        JSArray a = call.getArray("uids", new JSArray());
        long[] out = new long[a.length()];
        for (int i = 0; i < a.length(); i++) out[i] = a.getLong(i);
        return out;
    }

    @PluginMethod
    public void setRead(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String folder = call.getString("folder", "INBOX");
            boolean read = Boolean.TRUE.equals(call.getBoolean("read"));
            long[] uids = uidsOf(call);
            IMAPStore store = openStore(accountRow(email));
            try {
                IMAPFolder f = (IMAPFolder) store.getFolder(folder);
                f.open(Folder.READ_WRITE);
                try {
                    Message[] msgs = f.getMessagesByUID(uids);
                    List<Message> valid = new ArrayList<>();
                    for (Message m : msgs) if (m != null) valid.add(m);
                    f.setFlags(valid.toArray(new Message[0]), new Flags(Flags.Flag.SEEN), read);
                } finally { f.close(false); }
            } finally { store.close(); }
            SQLiteDatabase db = dbHelper.getWritableDatabase();
            for (long u : uids) {
                ContentValues v = new ContentValues();
                v.put("is_read", read ? 1 : 0);
                db.update("messages", v, "id = ?", new String[]{email + "::" + folder + "::" + u});
            }
            db.execSQL("UPDATE folders SET unread = (SELECT COUNT(*) FROM messages WHERE mailbox = ? AND folder = ? AND is_read = 0) WHERE mailbox = ? AND path = ? AND total <= 60",
                new Object[]{email, folder, email, folder});
            return null;
        });
    }

    private String resolveSpecial(String email, String wanted, String kind) {
        try (Cursor c = dbHelper.getReadableDatabase().rawQuery("SELECT path FROM folders WHERE mailbox = ? AND special_use = ? LIMIT 1", new String[]{email, kind})) {
            if (c.moveToFirst()) return c.getString(0);
        }
        return wanted;
    }

    @PluginMethod
    public void move(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String folder = call.getString("folder", "INBOX");
            String dest = call.getString("destination", "__TRASH__");
            JSObject a = accountRow(email);
            if ("__TRASH__".equals(dest)) dest = resolveSpecial(email, a.getString("trash_folder"), "trash");
            if ("__ARCHIVE__".equals(dest)) dest = resolveSpecial(email, a.getString("archive_folder"), "archive");
            if (folder.equals(dest)) {
                JSObject r = new JSObject();
                r.put("destination", dest);
                return r;
            }
            long[] uids = uidsOf(call);
            IMAPStore store = openStore(a);
            List<Long> movedUids = new ArrayList<>();
            try {
                IMAPFolder f = (IMAPFolder) store.getFolder(folder);
                f.open(Folder.READ_WRITE);
                try {
                    Folder target = store.getFolder(dest);
                    if (!target.exists()) target.create(Folder.HOLDS_MESSAGES);
                    Message[] msgs = f.getMessagesByUID(uids);
                    List<Message> valid = new ArrayList<>();
                    for (Message m : msgs) {
                        if (m != null) {
                            valid.add(m);
                            movedUids.add(f.getUID(m));
                        }
                    }
                    if (!valid.isEmpty()) {
                        Message[] arr = valid.toArray(new Message[0]);
                        if (store.hasCapability("MOVE")) {
                            f.moveMessages(arr, target);
                        } else {
                            f.copyMessages(arr, target);
                            f.setFlags(arr, new Flags(Flags.Flag.DELETED), true);
                            if (store.hasCapability("UIDPLUS")) f.expunge(arr);
                            else f.expunge();
                        }
                    }
                } finally { f.close(false); }
            } finally { store.close(); }
            SQLiteDatabase db = dbHelper.getWritableDatabase();
            for (long u : movedUids) db.delete("messages", "id = ?", new String[]{email + "::" + folder + "::" + u});
            JSObject r = new JSObject();
            r.put("destination", dest);
            return r;
        });
    }

    @PluginMethod
    public void createFolder(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String name = norm(call.getString("name")).replaceAll("[\\r\\n]", "");
            if (name.isEmpty()) throw new Exception("Nom de dossier requis");
            IMAPStore store = openStore(accountRow(email));
            String path;
            try {
                char sep = store.getDefaultFolder().getSeparator();
                boolean inboxPrefixed = store.getFolder("INBOX.Sent").exists() || store.getFolder("INBOX.Trash").exists();
                path = inboxPrefixed ? "INBOX" + sep + name : name;
                Folder f = store.getFolder(path);
                if (!f.exists()) f.create(Folder.HOLDS_MESSAGES);
                f.setSubscribed(true);
            } finally { store.close(); }
            JSObject r = new JSObject();
            r.put("path", path);
            return r;
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        async(call, () -> {
            JSObject b = call.getData();
            String email = norm(b.getString("fromMailbox", b.getString("mailbox", ""))).toLowerCase(Locale.ROOT);
            JSObject a = accountRow(email);
            if (a == null) throw new Exception("Boîte d'envoi inconnue");
            String to = norm(b.getString("to")).replaceAll("[\\r\\n]", " ");
            if (to.isEmpty()) throw new Exception("Destinataire requis");
            boolean ssl = a.getInteger("smtp_secure", 1) == 1;
            String host = a.getString("smtp_host");
            int port = a.getInteger("smtp_port", 465);
            Session s = Session.getInstance(smtpProps(host, port, ssl));
            MimeMessage msg = new MimeMessage(s);
            String label = norm(a.getString("label")).replaceAll("[\\r\\n\"<>]", " ");
            msg.setFrom(new InternetAddress(email, label, "UTF-8"));
            msg.setRecipients(Message.RecipientType.TO, InternetAddress.parse(to));
            String cc = norm(b.getString("cc", ""));
            String bcc = norm(b.getString("bcc", ""));
            if (!cc.isEmpty()) msg.setRecipients(Message.RecipientType.CC, InternetAddress.parse(cc.replaceAll("[\\r\\n]", " ")));
            if (!bcc.isEmpty()) msg.setRecipients(Message.RecipientType.BCC, InternetAddress.parse(bcc.replaceAll("[\\r\\n]", " ")));
            msg.setSubject(norm(b.getString("subject", "(Sans objet)")).replaceAll("[\\r\\n]", " "), "UTF-8");
            String irt = norm(b.getString("inReplyTo", ""));
            if (!irt.isEmpty()) {
                msg.setHeader("In-Reply-To", irt);
                msg.setHeader("References", norm(b.getString("references", irt)));
            }
            MimeMultipart mixed = new MimeMultipart("mixed");
            MimeBodyPart html = new MimeBodyPart();
            html.setContent(b.getString("html", ""), "text/html; charset=UTF-8");
            mixed.addBodyPart(html);
            JSONArray atts = b.has("attachments") && !b.isNull("attachments") ? b.optJSONArray("attachments") : null;
            long totalAttBytes = 0;
            if (atts != null) {
                if (atts.length() > 15) throw new Exception("Vous pouvez joindre au maximum 15 fichiers.");
                for (int i = 0; i < atts.length(); i++) {
                    JSONObject at = atts.getJSONObject(i);
                    byte[] data = Base64.decode(at.optString("base64", ""), Base64.DEFAULT);
                    totalAttBytes += data.length;
                    if (totalAttBytes > 20_000_000L) throw new Exception("Taille totale des pièces jointes > 20 Mo");
                    MimeBodyPart p = new MimeBodyPart();
                    p.setDataHandler(new DataHandler(new ByteArrayDataSource(data, at.optString("contentType", "application/octet-stream"))));
                    p.setFileName(at.optString("filename", "piece-jointe").replaceAll("[\\r\\n\"]", "_"));
                    mixed.addBodyPart(p);
                }
            }
            msg.setContent(mixed);
            msg.setSentDate(new Date());
            msg.saveChanges();

            String smtpPass = secrets.getString("smtp:" + email, secrets.getString("imap:" + email, ""));
            Transport t = s.getTransport(ssl ? "smtps" : "smtp");
            t.connect(host, port, a.getString("smtp_user"), smtpPass);
            try { t.sendMessage(msg, msg.getAllRecipients()); } finally { t.close(); }

            // Save a copy in the Sent folder (most IMAP providers do not do it server-side).
            try {
                IMAPStore store = openStore(a);
                try {
                    String sent = resolveSpecial(email, a.getString("sent_folder"), "sent");
                    Folder sf = store.getFolder(sent);
                    if (!sf.exists()) sf.create(Folder.HOLDS_MESSAGES);
                    msg.setFlag(Flags.Flag.SEEN, true);
                    sf.appendMessages(new Message[]{msg});
                } finally { store.close(); }
            } catch (Exception ignored) { }
            JSObject r = new JSObject();
            r.put("messageId", msg.getMessageID());
            return r;
        });
    }

    @PluginMethod
    public void getAttachment(PluginCall call) {
        async(call, () -> {
            String email = norm(call.getString("email")).toLowerCase(Locale.ROOT);
            String folder = call.getString("folder", "INBOX");
            long uid = longArg(call, "uid");
            int index = call.getInt("index", 0);
            IMAPStore store = openStore(accountRow(email));
            try {
                IMAPFolder f = (IMAPFolder) store.getFolder(folder);
                f.open(Folder.READ_ONLY);
                try {
                    Message m = f.getMessageByUID(uid);
                    if (m == null) throw new Exception("Message introuvable");
                    Body b = new Body();
                    walk(m, b);
                    if (index < 0 || index >= b.attParts.size()) throw new Exception("Pièce jointe introuvable");
                    Part p = b.attParts.get(index);
                    try (InputStream in = p.getInputStream()) {
                        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            if (out.size() > 25_000_000) throw new Exception("Pièce jointe trop volumineuse");
                        }
                        JSObject r = new JSObject();
                        r.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                        r.put("contentType", p.getContentType() != null ? p.getContentType().split(";")[0].trim() : "application/octet-stream");
                        r.put("filename", p.getFileName());
                        return r;
                    }
                } finally { f.close(false); }
            } finally { store.close(); }
        });
    }

    // ------------------------------------------------------------------ db

    private static class DbHelper extends SQLiteOpenHelper {
        DbHelper(Context ctx) { super(ctx, "mail.db", null, 1); }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE accounts (email TEXT PRIMARY KEY, label TEXT, imap_host TEXT, imap_port INTEGER, imap_secure INTEGER, imap_user TEXT, "
                + "smtp_host TEXT, smtp_port INTEGER, smtp_secure INTEGER, smtp_user TEXT, sent_folder TEXT, trash_folder TEXT, archive_folder TEXT, "
                + "signature_html TEXT, enabled INTEGER, last_sync_at TEXT, last_sync_error TEXT, created_at TEXT)");
            db.execSQL("CREATE TABLE folders (mailbox TEXT, path TEXT, name TEXT, special_use TEXT, total INTEGER, unread INTEGER, PRIMARY KEY (mailbox, path))");
            db.execSQL("CREATE TABLE folder_state (mailbox TEXT, path TEXT, uid_validity INTEGER, PRIMARY KEY (mailbox, path))");
            db.execSQL("CREATE TABLE messages (id TEXT PRIMARY KEY, mailbox TEXT, folder TEXT, uid INTEGER, message_id TEXT, in_reply_to TEXT, subject TEXT, "
                + "from_name TEXT, from_address TEXT, to_json TEXT, cc_json TEXT, date_iso TEXT, snippet TEXT, body_text TEXT, body_html TEXT, "
                + "body_loaded INTEGER, is_read INTEGER, has_att INTEGER, att_json TEXT)");
            db.execSQL("CREATE INDEX idx_msg_box_folder_date ON messages(mailbox, folder, date_iso DESC)");
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldV, int newV) { }
    }
}
