package de.toska.buch;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import org.json.JSONObject;

import java.io.*;
import java.security.MessageDigest;
import java.util.UUID;

/** Only the user-selected document tree is writable, even after an app update. */
final class BackupFolder {
    static final int FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final ContentResolver resolver;
    private final SharedPreferences prefs;

    BackupFolder(Context context) {
        resolver = context.getContentResolver();
        prefs = context.getSharedPreferences("backups", Context.MODE_PRIVATE);
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private String label(Uri document) throws IOException {
        try (Cursor c = resolver.query(document, new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c == null || !c.moveToFirst() || c.isNull(0)) throw new IOException();
            return c.getString(0);
        }
    }

    String choose(Uri uri) throws Exception {
        resolver.takePersistableUriPermission(uri, FLAGS);
        String display = label(root(uri));
        String old = prefs.getString("tree", "");
        String id = uri.toString().equals(old) ? prefs.getString("id", "") : UUID.randomUUID().toString();
        if (!prefs.edit().putString("tree", uri.toString()).putString("id", id).commit()) throw new IOException();
        if (!old.isEmpty() && !old.equals(uri.toString())) {
            try { resolver.releasePersistableUriPermission(Uri.parse(old), FLAGS); }
            catch (SecurityException ignored) {}
        }
        return new JSONObject().put("name", display).put("id", id).toString();
    }

    private String digest(Uri uri) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null) throw new IOException();
            byte[] buf = new byte[65536];
            for (int n; (n = stream.read(buf)) != -1;) sha.update(buf, 0, n);
        }
        StringBuilder text = new StringBuilder();
        for (byte b : sha.digest()) text.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        return text.toString();
    }

    private Uri child(Uri tree, String name) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = {Document.COLUMN_DISPLAY_NAME, Document.COLUMN_DOCUMENT_ID};
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException();
            while (cursor.moveToNext()) {
                if (name.equals(cursor.getString(0)))
                    return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(1));
            }
        }
        return null;
    }

    void store(JSONObject request, File source) throws Exception {
        String name = request.getString("name");
        String expected = request.getString("digest");
        if (!name.matches("Buch-[a-zA-Z0-9ÄÖÜäöüß _-]+-[0-9a-f]{32}\\.zip") ||
                !expected.matches("[0-9a-f]{64}") || !request.getString("folder").equals(prefs.getString("id", null)))
            throw new IOException();
        Uri tree = Uri.parse(prefs.getString("tree", ""));
        Uri existing = child(tree, name);
        if (source == null) {
            if (existing != null && digest(existing).equals(expected) &&
                    !DocumentsContract.deleteDocument(resolver, existing)) throw new IOException();
            return;
        }
        if (existing != null) throw new IOException();
        Uri dest = DocumentsContract.createDocument(resolver, root(tree), "application/zip", name);
        if (dest == null) throw new IOException();
        try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(dest, "wt")) {
            if (out == null) throw new IOException();
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) != -1;) out.write(buf, 0, n);
            out.flush();
        }
        if (!name.equals(label(dest)) || !expected.equals(digest(dest))) throw new IOException();
    }
}
