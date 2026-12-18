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
    int words=0;
    Set<String> unique=new HashSet<>();
    StringBuilder token=new StringBuilder();
    int lineCount=0;
    boolean ended=false, previousCR=false;
    for (int pos=0;pos<raw.length();) {
      int cp=raw.codePointAt(pos);pos+=Character.charCount(cp);
      if(Character.isWhitespace(cp)||Character.isSpaceChar(cp)) {
        if(token.length()>0){words++;unique.add(token.toString().toLowerCase(Locale.ROOT));token.setLength(0);}
      } else token.appendCodePoint(cp);
      boolean separator=cp=='\n'||cp=='\r'||cp==0x2028||cp==0x2029;
      if(separator && !(cp=='\n'&&previousCR))lineCount++;
      previousCR=cp=='\r';
      ended=separator;
    }
    if(token.length()>0){words++;unique.add(token.toString().toLowerCase(Locale.ROOT));}
    if(words==0) throw new IllegalArgumentException("Enter non-empty text.");
    if(!ended)lineCount++;
    return words+" words · "+chars+" characters · "+lineCount+" lines · "+unique.size()+" unique tokens";
  }
}
