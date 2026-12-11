import { Roboto } from "next/font/google";

/** The video cards imitate the video site's own title bar, which is set in Roboto. */
export const roboto = Roboto({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-roboto",
  display: "swap",
});
