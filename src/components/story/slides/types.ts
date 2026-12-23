import type { Palette } from "@/design/tokens";
import type { ShareCardFormat, StoryChapter, WrappedReport } from "@/domain/types";

export interface SlideProps {
  report: WrappedReport;
  chapter: StoryChapter;
  palette: Palette;
  /** True once the slide is on screen and its interlude has finished. */
  active: boolean;
  soundOn: boolean;
  format: ShareCardFormat;
}
