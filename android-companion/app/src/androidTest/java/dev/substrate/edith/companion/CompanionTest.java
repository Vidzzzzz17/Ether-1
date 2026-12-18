package dev.substrate.edith.companion;
import android.app.Activity;
import android.app.Instrumentation;
import android.appwidget.AppWidgetHost;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.*;
import java.util.concurrent.atomic.AtomicReference;

public class CompanionTest extends Instrumentation {
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    private static void check(boolean condition,String reason){if(!condition) throw new AssertionError(reason);}
    private void ui(Runnable code) {AtomicReference<Throwable> err=new AtomicReference<>();runOnMainSync(()->{try{code.run();}catch(Throwable e){err.set(e);}});if(err.get()!=null)throw new AssertionError(err.get());}
    @Override public void onStart() {
        Bundle result=new Bundle();AppWidgetHost host=null;int id=-1;
        try {
            Context ctx=getTargetContext();
            ComponentName main=new ComponentName(ctx,MainActivity.class);
            Intent start=new Intent(Intent.ACTION_MAIN).setComponent(main).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity app=startActivitySync(start);waitForIdleSync();
            ui(()->{
                TextView status=app.findViewById(R.id.status);check(status.getText().toString().contains("model inference is not included"),"truthful model status");
                ((EditText)app.findViewById(R.id.input_a)).setText("17");
                ((EditText)app.findViewById(R.id.input_b)).setText("19");
                ((Spinner)app.findViewById(R.id.op)).setSelection(2);
                app.findViewById(R.id.run).performClick();
                check(((TextView)app.findViewById(R.id.output)).getText().toString().equals("323"),"calculator UI");
                ((Spinner)app.findViewById(R.id.op)).setSelection(3);
                ((EditText)app.findViewById(R.id.input_b)).setText("0");app.findViewById(R.id.run).performClick();
                check(((TextView)app.findViewById(R.id.output)).getText().toString().contains("zero"),"division guard");
                app.findViewById(R.id.stats_tab).performClick();
                ((EditText)app.findViewById(R.id.text_input)).setText("one ONE\n猫");
                app.findViewById(R.id.run).performClick();
                check(((TextView)app.findViewById(R.id.output)).getText().toString().equals("3 words · 9 characters · 2 lines · 2 unique tokens"),"Unicode stats UI: "+((TextView)app.findViewById(R.id.output)).getText());
            });
            check(!java.util.Arrays.asList(ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions==null?new String[0]:ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions).contains("android.permission.INTERNET"),"network permission absent");
            AppWidgetManager mgr=AppWidgetManager.getInstance(ctx);
            ComponentName provider=new ComponentName(ctx,ToolsWidget.class);
            AppWidgetProviderInfo info=null;
            for(AppWidgetProviderInfo candidate:mgr.getInstalledProviders()) if(provider.equals(candidate.provider))info=candidate;
            check(info!=null,"registered homescreen widget");
            host=new AppWidgetHost(ctx,9095);id=host.allocateAppWidgetId();
            check(mgr.bindAppWidgetIdIfAllowed(id,provider),"widget host binding not granted");
            final AppWidgetHost h=host;final int widgetId=id;final AppWidgetProviderInfo widgetInfo=info;
            AtomicReference<AppWidgetHostView> hostView=new AtomicReference<>();
            ui(()->{
                h.startListening();
                AppWidgetHostView view=h.createView(ctx,widgetId,widgetInfo);hostView.set(view);
                app.setContentView(view);
            });
            // Exercise real provider update through Android AppWidgetManager for the bound host ID.
            new ToolsWidget().onUpdate(ctx,mgr,new int[]{widgetId});
            View widgetButton=null;
            for(int attempt=0;attempt<20;attempt++){
                waitForIdleSync();
                AtomicReference<View> button=new AtomicReference<>();
                ui(()->button.set(hostView.get().findViewById(R.id.widget_calc)));
                widgetButton=button.get();
                if(widgetButton!=null && widgetButton.hasOnClickListeners())break;
                Thread.sleep(300);
            }
            check(widgetButton!=null && widgetButton.hasOnClickListeners(),"widget actual updated RemoteViews rendered with pending intent");
            final View chosen=widgetButton;
            ui(()->{check(chosen.performClick(),"widget click");});
            boolean routed=false;
            for(int attempt=0;attempt<20;attempt++){
                waitForIdleSync();
                AtomicReference<Boolean> active=new AtomicReference<>(false);
                ui(()->active.set(app.findViewById(R.id.input_a)!=null&&"calculator".equals(app.getIntent().getStringExtra(MainActivity.EXTRA_MODE))));
                if(active.get()){routed=true;break;}
                Thread.sleep(300);
            }
            check(routed,"widget pending intent opened calculator");
            result.putString("stream","PASS actual Android UI calculator/statistics and rendered WidgetHost shortcut; no network permission.");finish(Activity.RESULT_OK,result);
        } catch(Throwable e){result.putString("stream","FAIL "+e.toString()+"\n"+android.util.Log.getStackTraceString(e));finish(Activity.RESULT_CANCELED,result);}
        finally {if(host!=null){if(id!=-1)host.deleteAppWidgetId(id);host.stopListening();}}
    }
}
