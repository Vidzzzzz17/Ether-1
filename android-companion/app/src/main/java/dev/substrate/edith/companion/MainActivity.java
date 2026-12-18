package dev.substrate.edith.companion;
import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.widget.*;
import android.graphics.drawable.GradientDrawable;

public class MainActivity extends Activity {
    static final String EXTRA_MODE="dev.substrate.edith.companion.mode";
    private final int paper=Color.rgb(248,246,239),ink=Color.rgb(32,50,49), accent=Color.rgb(40,98,86);
    private String mode="calculator";
    @Override public void onCreate(Bundle b) {
        super.onCreate(b); getWindow().setStatusBarColor(ink); getWindow().setNavigationBarColor(ink);
        route(getIntent());
    }
    @Override protected void onNewIntent(Intent intent) {super.onNewIntent(intent);setIntent(intent);route(intent);}
    private void route(Intent i) {String next=i.getStringExtra(EXTRA_MODE);render("stats".equals(next)?"stats":"calculator");}
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView text(String s,int size,int color){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);t.setPadding(0,dp(6),0,dp(6));return t;}
    private Button button(String title,int id) {Button b=new Button(this);b.setId(id);b.setText(title);b.setAllCaps(false);return b;}
    private EditText edit(String hint,int id,int max){EditText e=new EditText(this);e.setId(id);e.setHint(hint);e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});return e;}
    private void render(String next) {
        mode=next;
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(paper);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(20),dp(20),dp(20),dp(32));scroll.addView(root);
        TextView tag=text("SUBSTRATE  /  LOCAL PREVIEW",13,accent);tag.setTypeface(null,Typeface.BOLD);root.addView(tag);
        TextView title=text("Edith 1",38,ink);title.setId(R.id.title);title.setTypeface(Typeface.SERIF);root.addView(title);
        TextView status=text("Offline companion · Deterministic tools only. Android text model inference is not included; Ether-01 model runs separately on desktop.",14,ink);status.setId(R.id.status);root.addView(status);
        LinearLayout tabs=new LinearLayout(this);
        Button calculator=button("Calculator",R.id.calc_tab), stats=button("Text stats",R.id.stats_tab);
        calculator.setEnabled(!mode.equals("calculator"));stats.setEnabled(!mode.equals("stats"));
        calculator.setOnClickListener(v->render("calculator"));stats.setOnClickListener(v->render("stats"));
        tabs.addView(calculator,new LinearLayout.LayoutParams(0,-2,1));tabs.addView(stats,new LinearLayout.LayoutParams(0,-2,1));root.addView(tabs);
        LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);card.setPadding(dp(16),dp(12),dp(16),dp(16));
        GradientDrawable box=new GradientDrawable();box.setColor(Color.WHITE);box.setCornerRadius(dp(16));card.setBackground(box);root.addView(card);
        TextView result=text("Result appears here.",21,ink);result.setId(R.id.output);result.setTypeface(null,Typeface.BOLD);
        if(mode.equals("calculator")){
          card.addView(text("Bounded arithmetic",24,ink));
          EditText a=edit("First number",R.id.input_a,32), b=edit("Second number",R.id.input_b,32);
          a.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_SIGNED|InputType.TYPE_NUMBER_FLAG_DECIMAL);
          b.setInputType(a.getInputType());card.addView(a);Spinner selector=new Spinner(this);selector.setId(R.id.op);
          selector.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"+","−","×","÷"}));
          card.addView(selector);card.addView(b);Button run=button("Calculate",R.id.run);card.addView(run);
          run.setOnClickListener(v->{try{result.setText(Tools.calculate(a.getText().toString(),b.getText().toString(),selector.getSelectedItem().toString()));}
             catch(IllegalArgumentException ex){result.setText(ex.getMessage());}});
        } else {
          card.addView(text("Text metrics",24,ink));EditText input=edit("Enter up to 1,000 text characters",R.id.text_input,2000);
          input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);input.setGravity(Gravity.TOP);input.setMinLines(4);card.addView(input);
          Button run=button("Analyze locally",R.id.run);card.addView(run);run.setOnClickListener(v->{try{result.setText(Tools.stats(input.getText().toString()));}
            catch(IllegalArgumentException ex){result.setText(ex.getMessage());}});
          card.addView(text("Words use whitespace; unique tokens ignore case but retain punctuation. Text stays in this screen.",13,accent));
        }
        card.addView(result);
        root.addView(text("No network permission · No external storage · No account required",12,accent));
        setContentView(scroll);
    }
}
