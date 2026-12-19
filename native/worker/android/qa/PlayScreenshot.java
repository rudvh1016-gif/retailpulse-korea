import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;
import javax.imageio.ImageIO;

/** Export the emulator's own opaque pixels as a Play Store 24-bit RGB PNG. */
public final class PlayScreenshot {
    public static void main(String[] args) throws IOException {
        BufferedImage screen = ImageIO.read(System.in);
        if (screen == null) throw new IOException("Invalid emulator screenshot");
        int width = screen.getWidth(), height = screen.getHeight();
        if (width < 320 || height > 3840 || height < width || height > width * 2) {
            throw new IOException("Unsupported Play phone dimensions: " + width + "x" + height);
        }
        int[] pixels = screen.getRGB(0,0,width,height,null,0,width);
        for (int pixel : pixels) {
            if ((pixel >>> 24) != 255) throw new IOException("Unexpected transparent pixel");
        }
        BufferedImage rgb = new BufferedImage(width,height,BufferedImage.TYPE_INT_RGB);
        rgb.setRGB(0,0,width,height,pixels,0,width);
        File output = new File(args[0]);
        if (!ImageIO.write(rgb,"png",output)) throw new IOException("PNG writer missing");
        byte[] png = Files.readAllBytes(output.toPath());
        BufferedImage result = ImageIO.read(output);
        if (png[24] != 8 || png[25] != 2 || result.getWidth() != width || result.getHeight() != height
                || !Arrays.equals(pixels,result.getRGB(0,0,width,height,null,0,width))) {
            throw new IOException("Conversion changed screenshot data");
        }
        System.out.println(output.getName() + " RGB24 " + width + "x" + height + " verified");
    }
}
