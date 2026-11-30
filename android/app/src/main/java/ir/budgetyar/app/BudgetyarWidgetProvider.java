package ir.budgetyar.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class BudgetyarWidgetProvider extends AppWidgetProvider {
    static final String QUICK_EXPENSE = "ir.budgetyar.app.QUICK_EXPENSE";

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("budgetyar-widget", Context.MODE_PRIVATE);
    }

    private static String localDay() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    static void store(Context context, boolean enabled, String spent, String remaining, boolean visible) {
        SharedPreferences.Editor edit = preferences(context).edit().clear().putBoolean("enabled", enabled);
        if (enabled && visible) edit.putString("spent", spent).putString("remaining", remaining).putString("day", localDay());
        edit.apply();
        refreshAll(context);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, BudgetyarWidgetProvider.class));
        render(context, manager, ids);
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids) {
        if (ids.length == 0) return;
        SharedPreferences values = preferences(context);
        boolean locked = context.getSharedPreferences("budgetyar-privacy", Context.MODE_PRIVATE).getBoolean("lock-enabled", false);
        boolean visible = values.getBoolean("enabled", false) && !locked && localDay().equals(values.getString("day", ""));
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.budgetyar_widget);
        views.setTextViewText(R.id.widget_spent, "خرج امروز · " + (visible ? values.getString("spent", "—") : "—"));
        views.setTextViewText(R.id.widget_remaining, "بودجهٔ باقی‌ماندهٔ ماه · " + (visible ? values.getString("remaining", "—") : "—"));
        Intent add = new Intent(context, MainActivity.class).setAction(QUICK_EXPENSE);
        PendingIntent pending = PendingIntent.getActivity(context, 62, add, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_add, pending);
        manager.updateAppWidget(ids, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }
}
