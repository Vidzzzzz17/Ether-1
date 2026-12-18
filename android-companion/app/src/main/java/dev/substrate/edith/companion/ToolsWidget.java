package dev.substrate.edith.companion;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
public class ToolsWidget extends AppWidgetProvider {
    private PendingIntent shortcut(Context context, int requestCode, String mode) {
        Intent intent=new Intent(context, MainActivity.class).putExtra(MainActivity.EXTRA_MODE,mode)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context,requestCode,intent,PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id:ids) {
            RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.tools_widget);
            view.setOnClickPendingIntent(R.id.widget_calc,shortcut(context,1,"calculator"));
            view.setOnClickPendingIntent(R.id.widget_stats,shortcut(context,2,"stats"));
            manager.updateAppWidget(id,view);
        }
    }
}
