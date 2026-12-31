package io.github.valdrmarr.ironjoker;
import java.nio.file.Files;
import java.nio.file.Paths;
final class PageTest {
    static void check(boolean ok){ if(!ok) throw new AssertionError(); }
    public static void main(String[] args)throws Exception {
        int count=0;
        for(String file:args) {
            String s=Files.readString(Paths.get(file));
            String version=file.contains("0722")?"0.7.22":file.contains("0721")?"0.7.21":
                file.contains("0720")?"0.7.20":"0.7.23";
            String code="70"+version.substring(4);
            for(int install:new int[]{7019,7020,7021,7022,7023}){
                check(DirectPage.message(s,install).equals("ij-direct:"+install+":"+code+":"+version));
                count++;
            }
            for(String invalid:new String[]{null,"",s+s,s.replace("github.com/valdrmarr","wrong.invalid/other"),s.replace("Версия ","removed"),s.replace("<code>","<b>"),s.replace("-direct.apk","-other.apk"),s.replace("https://valdrmarr.github.io/","http://localhost/")}) {
                check(DirectPage.message(invalid,7020)==null);
                count++;
            }
        }
        System.out.println("Passed "+count+" checks");
    }
}
