package app.meuritmo.livre;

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

// Widget da tela inicial: "Pode gastar hoje". Não roda o app; mostra o que o
// app guardou da última vez. Na virada do dia usa o valor de amanhã (o limite
// se você não gastar mais nada). Se o app não abre há mais de um dia, pede
// para abrir. O Android redesenha a cada 30 minutos, mais ou menos.
public class LivreWidget extends AppWidgetProvider {
    static final String PREFS = "livre_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            manager.updateAppWidget(id, montar(context));
        }
    }

    static void atualizarTodos(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, LivreWidget.class));
        for (int id : ids) {
            manager.updateAppWidget(id, montar(context));
        }
    }

    static RemoteViews montar(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String hoje = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String titulo;
        String valor;
        String detalhe;
        if (hoje.equals(p.getString("dia", ""))) {
            titulo = p.getString("titulo", "Pode gastar hoje");
            valor = p.getString("valor", "—");
            detalhe = p.getString("detalhe", "");
        } else if (hoje.equals(p.getString("amanha", "")) && !p.getString("valorAmanha", "").isEmpty()) {
            titulo = "Pode gastar hoje";
            valor = p.getString("valorAmanha", "—");
            detalhe = p.getString("detalheAmanha", "");
        } else {
            titulo = "Livre";
            valor = "—";
            detalhe = "Abra o app para atualizar";
        }
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.livre_widget);
        views.setTextViewText(R.id.widget_titulo, titulo);
        views.setTextViewText(R.id.widget_valor, valor);
        views.setTextViewText(R.id.widget_detalhe, detalhe);
        Intent abrir = new Intent(context, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent toque = PendingIntent.getActivity(context, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_raiz, toque);
        return views;
    }
}
