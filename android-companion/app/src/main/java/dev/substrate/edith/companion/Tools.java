package dev.substrate.edith.companion;
import java.math.BigDecimal;
import java.math.MathContext;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

final class Tools {
  private static BigDecimal number(String raw) {
    String input=raw.trim();
    if(input.length()>32 || !input.matches("[+-]?[0-9]+(?:\\.[0-9]+)?")) throw new IllegalArgumentException("Enter a decimal number (up to 32 characters).");
    BigDecimal value=new BigDecimal(input);
    if(value.abs().compareTo(new BigDecimal("1000000000"))>0) throw new IllegalArgumentException("Inputs must be within ±1,000,000,000.");
    return value;
  }
  static String calculate(String a,String b,String op) {
    BigDecimal x=number(a),y=number(b),z;
    switch(op) {
      case "+": z=x.add(y);break;case "−":z=x.subtract(y);break;case "×":z=x.multiply(y);break;
      case "÷": if(y.signum()==0) throw new IllegalArgumentException("Cannot divide by zero.");z=x.divide(y,MathContext.DECIMAL128);break;
      default:throw new IllegalArgumentException("Unknown operation.");
    }
    return z.stripTrailingZeros().toPlainString();
  }
  static String stats(String raw) {
    if(raw.codePointCount(0,raw.length())>1000 || raw.trim().isEmpty()) throw new IllegalArgumentException("Enter up to 1,000 non-empty text characters.");
    if(raw.codePoints().anyMatch(c->Character.isISOControl(c)&&c!='\n'&&c!='\r'&&c!='\t')) throw new IllegalArgumentException("Control characters are not supported.");
    int chars=raw.codePointCount(0,raw.length());
    String trimmed=raw.replaceAll("(?U)^\\s+|\\s+$","");
    if(trimmed.isEmpty()) throw new IllegalArgumentException("Enter non-empty text.");
    String[] words=trimmed.split("(?U)\\s+");
    Set<String> unique=new HashSet<>();
    for(String w:words)unique.add(w.toLowerCase(Locale.ROOT));
    String[] lines=raw.split("\\R",-1);
    int lineCount=lines.length-((lines.length>1&&lines[lines.length-1].isEmpty())?1:0);
    return words.length+" words · "+chars+" characters · "+lineCount+" lines · "+unique.size()+" unique tokens";
  }
}
