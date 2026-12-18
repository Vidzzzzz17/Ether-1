package dev.substrate.localmodel.preview;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputFilter;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

public class AskActivity extends Activity {
 public static final String ACTION="dev.substrate.localmodel.ASK";
 static final String HASH="7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed";
 static final String URL="https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/6dd44a1/qwen2.5-0.5b-instruct-q4_0.gguf";
 static final ExecutorService worker=Executors.newSingleThreadExecutor();
 static native byte[] infer(String path,byte[] prompt,AtomicBoolean canceled);
 static {System.loadLibrary("substrate_model");}
 private EditText prompt;private TextView status,answer;private Button generate,send,importButton,cancelButton;private boolean busy=false,returnable=false;private AtomicBoolean canceled;
 private File model(){return new File(getFilesDir(),"qwen.gguf");}
 private TextView label(LinearLayout box,String value,int id){TextView v=new TextView(this);v.setText(value);if(id!=0)v.setId(id);v.setTextSize(17);box.addView(v);return v;}
 private Button button(LinearLayout box,String title,int id,Runnable code){Button b=new Button(this);b.setText(title);if(id!=0)b.setId(id);box.addView(b);b.setOnClickListener(v->code.run());return b;}
 private void update(){generate.setEnabled(!busy&&model().isFile());prompt.setEnabled(!busy);importButton.setEnabled(!busy);cancelButton.setEnabled(busy);send.setEnabled(!busy&&returnable&&!answer.getText().toString().isEmpty());}
 @Override public void onCreate(Bundle saved){super.onCreate(saved);setResult(RESULT_CANCELED);ScrollView scroll=new ScrollView(this);LinearLayout box=new LinearLayout(this);box.setPadding(24,24,24,24);box.setOrientation(LinearLayout.VERTICAL);scroll.addView(box);setContentView(scroll);
 label(box,"Substrate Local Model",0).setTextSize(25);label(box,"Qwen2.5-0.5B-Instruct Q4_0 by Qwen. Offline CPU preview, no Ollama or AI service. Replies can be wrong. One-time 429 MB model file required.",0);
 status=label(box,model().isFile()?"Model file present; verified before inference.":"Import the official GGUF first.",R.id.status);
 button(box,"Open official model download",0,()->{if(busy)return;try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(URL)));}catch(Exception e){status.setText("No external browser available.");}});
 importButton=button(box,"Import GGUF",R.id.import_model,()->{Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_LOCAL_ONLY,true).putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents","primary:Download"));status.setText("Choose the downloaded official model…");startActivityForResult(picker,1);});
 label(box,"Review or type your prompt (never auto-sent)",0);prompt=new EditText(this);prompt.setId(R.id.prompt);prompt.setSaveEnabled(false);prompt.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1500)});prompt.setMinLines(3);box.addView(prompt);if(ACTION.equals(getIntent().getAction()))try{String incoming=getIntent().getStringExtra("prompt");if(incoming!=null&&incoming.length()<=1500)prompt.setText(incoming);else if(incoming!=null)status.setText("Incoming prompt rejected: max 1500 characters.");}catch(RuntimeException ignored){status.setText("Invalid prompt ignored.");}
 generate=button(box,"Generate on this device",R.id.generate,()->generate());
 cancelButton=button(box,"Cancel",R.id.cancel,()->{if(canceled!=null)canceled.set(true);status.setText("Cancel requested; waiting for current operation.");});
 answer=label(box,"",R.id.answer);answer.setTextIsSelectable(true);send=button(box,"Return answer to requesting app",R.id.return_answer,()->{if(!busy&&returnable&&getCallingActivity()!=null){setResult(RESULT_OK,new Intent().putExtra("answer",answer.getText().toString()));finish();}});
 returnable=false;send.setVisibility(ACTION.equals(getIntent().getAction())&&getCallingActivity()!=null?android.view.View.VISIBLE:android.view.View.GONE);update();
 }
 static void verify(File f,AtomicBoolean stop)throws Exception{if(!f.isFile()||f.length()>500000000)throw new IOException("Model missing or oversize");MessageDigest md=MessageDigest.getInstance("SHA-256");byte[] buf=new byte[1048576];try(InputStream in=new FileInputStream(f)){for(int n;(n=in.read(buf))>=0;){if(stop.get())throw new IOException("Canceled");md.update(buf,0,n);}}StringBuilder h=new StringBuilder();for(byte b:md.digest())h.append(String.format(java.util.Locale.ROOT,"%02x",b&255));if(!HASH.equals(h.toString()))throw new IOException("Model checksum mismatch");}
 private void begin(String message){busy=true;returnable=false;answer.setText("");canceled=new AtomicBoolean(false);status.setText(message);update();}
 private void finishJob(String text,String result){runOnUiThread(()->{if(isFinishing()||isDestroyed())return;busy=false;returnable=result!=null;status.setText(text);answer.setText(result==null?"":result);update();});}
 private void generate(){if(busy)return;String q=prompt.getText().toString().trim();if(q.isEmpty()){status.setText("Enter a prompt.");return;}begin("Verifying and generating on CPU…");AtomicBoolean stop=canceled;worker.execute(()->{try{verify(model(),stop);String response=new String(infer(model().getAbsolutePath(),q.getBytes(StandardCharsets.UTF_8),stop),StandardCharsets.UTF_8).trim();if(stop.get())throw new IOException("Canceled");if(response.isEmpty()||response.length()>4000)throw new IOException("Empty or oversized response");finishJob("Generated locally; review before returning.",response);}catch(Exception|LinkageError e){finishJob("Failed: "+e.getMessage(),null);}});}
 @Override protected void onActivityResult(int req,int result,Intent data){super.onActivityResult(req,result,data);if(req!=1||busy)return;if(result!=RESULT_OK||data==null||data.getData()==null){status.setText("Import canceled.");return;}Uri uri=data.getData();begin("Verifying selected model file…");AtomicBoolean stop=canceled;worker.execute(()->{File tmp=null;try{tmp=File.createTempFile("model",".part",getFilesDir());try(InputStream in=getContentResolver().openInputStream(uri);FileOutputStream out=new FileOutputStream(tmp)){if(in==null)throw new IOException("Unable to read file");byte[] b=new byte[1048576];long total=0;for(int n;(n=in.read(b))>=0;){if(stop.get())throw new IOException("Canceled");total+=n;if(total>500000000)throw new IOException("File too large");out.write(b,0,n);}out.getFD().sync();}verify(tmp,stop);if(stop.get()||!tmp.renameTo(model()))throw new IOException("Unable to install model");finishJob("Official model verified and ready.",null);}catch(Exception e){finishJob("Import failed: "+e.getMessage(),null);}finally{if(tmp!=null&&tmp.exists())tmp.delete();}});}
 @Override protected void onDestroy(){if(canceled!=null)canceled.set(true);super.onDestroy();}
}