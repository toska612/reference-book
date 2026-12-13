package de.toska.buch;
import android.graphics.*;
import android.graphics.pdf.*;
import android.os.*;
import android.print.*;
import java.io.*;
import java.util.concurrent.Executor;

final class PDFPrint extends PrintDocumentAdapter {
    private final File source;
    private final Executor io;
    PDFPrint(File source,Executor io){this.source=source;this.io=io;}
    @Override public void onLayout(PrintAttributes old,PrintAttributes attrs,CancellationSignal signal,LayoutResultCallback cb,Bundle extras){
        if(signal.isCanceled()){cb.onLayoutCancelled();return;}
        try(PdfRenderer pdf=new PdfRenderer(ParcelFileDescriptor.open(source,ParcelFileDescriptor.MODE_READ_ONLY))){
            cb.onLayoutFinished(new PrintDocumentInfo.Builder("Buch.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(pdf.getPageCount()).build(),false);
        }catch(IOException e){cb.onLayoutFailed("PDF nicht verfügbar.");}
    }
    @Override public void onWrite(PageRange[] ranges,ParcelFileDescriptor dest,CancellationSignal signal,WriteResultCallback cb){
        io.execute(()->{
            try(OutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(dest);
                PdfRenderer pdf=new PdfRenderer(ParcelFileDescriptor.open(source,ParcelFileDescriptor.MODE_READ_ONLY))){
                if(ranges.length==1&&ranges[0].getStart()==0&&ranges[0].getEnd()>=pdf.getPageCount()-1){
                    try(InputStream in=new FileInputStream(source)){
                        byte[] buffer=new byte[65536];int n;
                        while((n=in.read(buffer))!=-1){
                            if(signal.isCanceled()){cb.onWriteCancelled();return;}
                            out.write(buffer,0,n);
                        }
                    }
                }else { PdfDocument selected=new PdfDocument(); try {
                    for(int i=0;i<pdf.getPageCount();i++){
                        if(signal.isCanceled()){cb.onWriteCancelled();return;}
                        boolean keep=false;
                        for(PageRange range:ranges)if(i>=range.getStart()&&i<=range.getEnd())keep=true;
                        if(!keep)continue;
                        try(PdfRenderer.Page page=pdf.openPage(i)){
                            int w=page.getWidth(),h=page.getHeight();
                            PdfDocument.Page dst=selected.startPage(new PdfDocument.PageInfo.Builder(w,h,i+1).create());
                            Bitmap image=Bitmap.createBitmap(w*2,h*2,Bitmap.Config.ARGB_8888);
                            image.eraseColor(Color.WHITE);
                            page.render(image,null,null,PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                            dst.getCanvas().drawBitmap(image,null,new Rect(0,0,w,h),null);
                            selected.finishPage(dst);image.recycle();
                        }
                    }
                    selected.writeTo(out); }finally{selected.close();}
                }
                out.flush();cb.onWriteFinished(ranges);
            }catch(Exception e){cb.onWriteFailed("Druckausgabe fehlgeschlagen.");}
        });
    }
    @Override public void onFinish(){source.delete();}
}
