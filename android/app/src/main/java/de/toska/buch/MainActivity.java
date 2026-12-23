package de.toska.buch;

import android.app.Activity;
import android.content.*;
import android.graphics.Color;
import com.google.android.gms.auth.api.identity.Identity;
import android.net.Uri;
import android.os.*;
import android.print.PrintManager;
import android.speech.tts.*;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.webkit.WebSettings;
import android.webkit.WebViewClient;
import androidx.core.content.FileProvider;
import androidx.webkit.*;
import com.google.android.gms.auth.api.identity.*;
import com.google.android.gms.common.api.Scope;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK=11, WRITE=12, AUTH=13, FOLDER=14;
    private static final String SCOPE="https://www.googleapis.com/auth/drive.appdata";
    private final Map<String,File> files=new ConcurrentHashMap<>();
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private File writing;
    private Reply saveReply, authReply, folderReply;
    private BackupFolder backups;
    private TextToSpeech tts;
    private boolean ready, fullscreen;
    private String speaking="";
    private volatile int offset;
    private int generation;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        backups=new BackupFolder(this);
        web=new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((view,insets)->{
            view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        web.setBackgroundColor(Color.rgb(255,249,246));
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebViewAssetLoader loader=new WebViewAssetLoader.Builder().addPathHandler("/",path->{
            if (path.contains("..")) return null;
            String mime=path.endsWith(".mjs")||path.endsWith(".js")?"text/javascript":
                path.endsWith(".wasm")?"application/wasm":path.endsWith(".gz")?"application/octet-stream":
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(MimeTypeMap.getFileExtensionFromUrl(path));
            try {return new WebResourceResponse(mime==null?"application/octet-stream":mime,null,getAssets().open(path));}
            catch(IOException e){return null;}
        }).build();
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                if (!ORIGIN.equals(req.getUrl().getScheme()+"://"+req.getUrl().getAuthority())) return null;
                WebResourceResponse resource=loader.shouldInterceptRequest(req.getUrl());
                return resource!=null?resource:new WebResourceResponse("text/plain","utf-8",404,"Not found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);
                chooser=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String types=String.join(",",params.getAcceptTypes());
                i.setType(types.contains("pdf")?"application/pdf":types.contains("image")?"image/*":"*/*");
                startActivityForResult(i,PICK);return true;
            }
        });
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){
            web.loadData("Bitte Android System WebView aktualisieren.","text/plain","UTF-8");return;
        }
        WebViewCompat.addWebMessageListener(web,"buch",Collections.singleton(ORIGIN),
            (view,message,source,mainFrame,proxy)->{
                if(!mainFrame || !ORIGIN.equals(source.getScheme()+"://"+source.getAuthority()))return;
                try{
                    JSONObject q=new JSONObject(message.getData());
                    Reply reply=new Reply(proxy,q.getString("id"));
                    try{handle(q,reply);}catch(Exception e){reply.error("Systemaktion fehlgeschlagen. Berechtigungen prüfen.");}
                }catch(JSONException ignored){}
            });
        tts=new TextToSpeech(this,status->ready=status==TextToSpeech.SUCCESS);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
            public void onDone(String id){}
            public void onStart(String id){position(id,0);}
            public void onError(String id){}
            public void onRangeStart(String id,int start,int end,int frame){position(id,start);}
            void position(String id,int start){
                String[] parts=id.split(":");
                if(parts.length==2&&Integer.parseInt(parts[0])==generation)offset=Integer.parseInt(parts[1])+start;
            }
        });
        File[] old=new File(getCacheDir(),"exports").listFiles();
        if(old!=null)for(File f:old)if(f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
        web.loadUrl(ORIGIN+"/index.html");
    }
    private final class Reply {
        final JavaScriptReplyProxy proxy; final String id;
        Reply(JavaScriptReplyProxy proxy,String id){this.proxy=proxy;this.id=id;}
        void send(String result,String error){runOnUiThread(()->{
            try{proxy.postMessage(new JSONObject().put("id",id).put("result",result).put("error",error).toString());}
            catch(JSONException ignored){}
        });}
        void ok(String s){send(s,null);}
        void error(String s){send("",s);}
    }
    private void handle(JSONObject q,Reply reply)throws Exception {
        String action=q.getString("action"),key=q.optString("handle");
        File file=files.get(key);
        switch(action){
        case "chooseBackups":
            if(folderReply!=null)throw new IOException();
            folderReply=reply;
            try{
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                        .addFlags(BackupFolder.FLAGS|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),FOLDER);
            }catch(Exception e){folderReply=null;throw e;}
            return;
        case "retireBackup": case "backup":
            boolean retire=action.equals("retireBackup");
            if(!retire && file==null)throw new IOException();
            io.execute(()->{
                try{backups.store(q,retire?null:file);reply.ok("");}
                catch(Exception e){reply.error("Sicherungsordner, Berechtigung und freien Speicher prüfen.");}
            });return;
        case "begin":{
            String id=UUID.randomUUID().toString();
            File dir=new File(getCacheDir(),"exports");
            dir.mkdirs();
            File f=new File(dir,id+"-"+q.getString("name").replaceAll("[^\\p{L}0-9._ -]","_"));
            if(!f.createNewFile())throw new IOException();
            files.put(id,f);reply.ok(id);return;
        }
        case "append":
            io.execute(()->{try(FileOutputStream out=new FileOutputStream(file,true)){
                out.write(Base64.decode(q.optString("data"),Base64.DEFAULT));reply.ok("");
            }catch(Exception e){reply.error("Datei konnte nicht geschrieben werden.");}});return;
        case "finish": files.remove(key);if(file!=null)file.delete();break;
        case "save":
            if(file==null||saveReply!=null)throw new IOException();
            writing=file;saveReply=reply;
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(q.getString("type")).putExtra(Intent.EXTRA_TITLE,q.getString("name")),WRITE);return;
        case "share":{
            Uri uri=FileProvider.getUriForFile(this,getPackageName()+".files",file);
            Intent share=new Intent(Intent.ACTION_SEND).setType(q.getString("type")).putExtra(Intent.EXTRA_STREAM,uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(share,"Teilen"));files.remove(key);break;
        }
        case "print":
            ((PrintManager)getSystemService(PRINT_SERVICE)).print(q.getString("name"),new PDFPrint(file,io),null);
            files.remove(key);break;
        case "external":{
            Uri uri=Uri.parse(q.getString("url"));
            if("https".equals(uri.getScheme())||"http".equals(uri.getScheme()))startActivity(new Intent(Intent.ACTION_VIEW,uri));break;
        }
        case "fullscreen":
            fullscreen=!fullscreen;
            if(Build.VERSION.SDK_INT>=30){
                if(fullscreen)getWindow().getInsetsController().hide(WindowInsets.Type.systemBars());
                else getWindow().getInsetsController().show(WindowInsets.Type.systemBars());
            }else web.setSystemUiVisibility(fullscreen?5894:0);break;
        case "token":
            if(authReply!=null){reply.error("Anmeldung läuft bereits.");return;}
            authReply=reply;
            AuthorizationRequest request=AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
            Identity.getAuthorizationClient(this).authorize(request).addOnSuccessListener(result->{
                if(result.hasResolution()){
                    if(!q.optBoolean("interactive")){authError();return;}
                    try{startIntentSenderForResult(result.getPendingIntent().getIntentSender(),AUTH,null,0,0,0);}
                    catch(Exception e){authError();}
                }else grant(result);
            }).addOnFailureListener(e->authError());return;
        case "disconnect":break; // No application token store on Android.
        case "voices":{
            JSONArray voices=new JSONArray();
            if(ready&&tts.getVoices()!=null)for(Voice v:tts.getVoices())if(!v.isNetworkConnectionRequired())voices.put(v.getName());
            reply.ok(voices.toString());return;
        }
        case "speak":
            if(!ready){reply.error("Sprachsynthese noch nicht verfügbar.");return;}
            speaking=q.getString("text");offset=0;tts.setLanguage(Locale.forLanguageTag(q.optString("lang","de-DE")));
            if(tts.getVoices()!=null)for(Voice v:tts.getVoices())if(v.getName().equals(q.optString("voice"))&&!v.isNetworkConnectionRequired())tts.setVoice(v);
            play();break;
        case "pause":generation++;tts.stop();break;
        case "resume":play();break;
        case "cancel":generation++;tts.stop();speaking="";offset=0;break;
        default:reply.error("Unbekannte Aktion.");return;
        }
        reply.ok("");
    }
    private void play(){
        generation++;tts.stop();
        for(int i=offset;i<speaking.length();){
            int end=Math.min(i+900,speaking.length());
            if(end<speaking.length()&&speaking.lastIndexOf(' ',end)>i)end=speaking.lastIndexOf(' ',end)+1;
            tts.speak(speaking.substring(i,end),TextToSpeech.QUEUE_ADD,null,generation+":"+i);i=end;
        }
    }
    private void grant(AuthorizationResult result){
        if(result.getAccessToken()==null){authError();return;}
        if(authReply!=null)authReply.ok(result.getAccessToken());authReply=null;
    }
    private void authError(){
        if(authReply!=null)authReply.error("Google Drive nicht autorisiert. Play-Dienste, Paketname und SHA-1 prüfen.");
        authReply=null;
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
        if(request==FOLDER && folderReply!=null){
            Reply reply=folderReply;folderReply=null;
            if(uri==null){reply.ok("");return;}
            io.execute(()->{
                try{reply.ok(backups.choose(uri));}
                catch(Exception e){reply.error("Bitte einen beschreibbaren Ordner auswählen.");}
            });return;
        }
        if(request==PICK&&chooser!=null){chooser.onReceiveValue(uri==null?null:new Uri[]{uri});chooser=null;}
        if(request==AUTH)try{grant(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data));}catch(Exception e){authError();}
        if(request==WRITE&&saveReply!=null){
            Reply reply=saveReply;saveReply=null;File f=writing;
            if(uri==null){reply.error("Speichern abgebrochen.");return;}
            io.execute(()->{
                try(InputStream in=new FileInputStream(f);OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                    byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
                    out.flush();reply.ok("");
                }catch(Exception e){reply.error("Ausgabe konnte nicht gespeichert werden.");}
            });
        }
    }
    @Override protected void onDestroy(){if(tts!=null)tts.shutdown();io.shutdown();web.destroy();super.onDestroy();}
}
