package dev.substrate.localmodel.preview;
import android.app.*;import android.content.*;import android.os.Bundle;import android.widget.*;import java.util.concurrent.atomic.AtomicReference;
public class ModelTest extends Instrumentation {
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 static void check(boolean v,String why){if(!v)throw new AssertionError(why);}
 void ui(Runnable work){AtomicReference<Throwable> e=new AtomicReference<>();runOnMainSync(()->{try{work.run();}catch(Throwable t){e.set(t);}});if(e.get()!=null)throw new AssertionError(e.get());}
 @Override public void onStart(){Bundle b=new Bundle();try{
 Context c=getTargetContext();Activity a=startActivitySync(new Intent(AskActivity.ACTION).setComponent(new ComponentName(c,AskActivity.class)).putExtra("prompt","What is 2+2? Reply with only the number.").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));waitForIdleSync();
 ui(()->{check(((EditText)a.findViewById(R.id.prompt)).getText().toString().contains("2+2"),"incoming prompt not displayed");check(((TextView)a.findViewById(R.id.answer)).getText().length()==0,"prompt auto executed");check(!a.findViewById(R.id.return_answer).isEnabled(),"early export");check(a.findViewById(R.id.generate).isEnabled(),"model missing");a.findViewById(R.id.generate).performClick();});
 String status="",result="";for(int i=0;i<180;i++){AtomicReference<String> s=new AtomicReference<>(),r=new AtomicReference<>();ui(()->{s.set(((TextView)a.findViewById(R.id.status)).getText().toString());r.set(((TextView)a.findViewById(R.id.answer)).getText().toString());});status=s.get();result=r.get();if(status.startsWith("Generated")||status.startsWith("Failed"))break;Thread.sleep(1000);}
 check(status.startsWith("Generated"),"inference failed: "+status);check(result.matches("(?s).*\\b4\\b.*"),"arithmetic response incorrect: "+result);check(!result.trim().isEmpty(),"empty answer");b.putString("stream","PASS real Android Qwen inference: "+result+"\n");finish(Activity.RESULT_OK,b);
 }catch(Throwable t){b.putString("stream","FAIL "+android.util.Log.getStackTraceString(t));finish(Activity.RESULT_CANCELED,b);}}
}