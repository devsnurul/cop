import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { Phone } from "@/app/art";
import { Page, type Question } from "@/components/guide";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MOBILE_APP } from "@/lib/mobile-app";
import { publicPage, SITE_NAME, SITE_URL } from "@/lib/site";

const NAME = "Install";
export const metadata = publicPage("Install on Android and iPhone", "/install", "Put Joint Venture on your home screen. Free on Android, iPhone and computers, with no store account. Clear steps for each device.");

type Step = readonly [name: string, text: string];
const ANDROID_HOME: Step[] = [
  ["Open this site in Chrome", "Go to jointventure.space on your phone."],
  ["Open the menu", "Tap the three dots at the top right."],
  ["Add it", "Tap Add to Home screen, then Install. The name can differ a little between phones."],
];
const ANDROID_FILE: Step[] = [
  ["Download the app", "Open this page on your phone and tap the button above."],
  ["Allow it once", "Android asks if your browser may install apps. It asks this for every app from outside a store. Allow it only for this download."],
  ["Install", "Go back to the file, tap it, and choose Install."],
  ["Close the door again", "In Settings, search for “Install unknown apps” and turn it off for your browser."],
];
const IPHONE: Step[] = [
  ["Open this site in Safari", "Go to jointventure.space. On some iPhones the next step works only in Safari."],
  ["Tap Share", "It is the square with an arrow. If you don't see it, tap the three dots first."],
  ["Choose Add to Home Screen", "Scroll down the list to find it. Leave Open as Web App on, if you see it, and tap Add."],
];
const COMPUTER: Step[] = [
  ["Open this site in Chrome or Edge", "Go to jointventure.space on your computer."],
  ["Look at the end of the address bar", "Click the small install icon. You can also find it in the browser menu, under Cast, save, and share in Chrome or Apps in Edge."],
  ["Click Install", "The app gets its own window and icon."],
];

const QUESTIONS: Question[] = [
  ["Is it in Google Play or the App Store?", "Not yet. On an iPhone, add it to your home screen. When a store version is ready, this page will say so."],
  ["Do I need an account to install it?", "No, but you need one to use it. You sign in with Google. During early access that works only for people we have invited."],
  ["Does it work without internet?", "It needs a connection to show your group's records. When you add the site to your home screen, it opens a page that says you are offline, and it keeps no records of your group on the phone."],
  ["Will I lose anything if I remove it?", "No. Your group's records are not kept in the app. Sign in again on any device and they are there."],
  ["How do I update it?", MOBILE_APP.available ? "What you add to the home screen is always up to date. For the Android app file, come back to this page, download the new file and install it over the old one." : "You don't have to. What you add to the home screen opens the newest version each time you are online."],
];

const howTo = (name: string, steps: Step[]) => ({ "@type": "HowTo", name, step: steps.map(([title, text], i) => ({ "@type": "HowToStep", position: i + 1, name: title, text })) });
const [HOW_ANDROID, HOW_IPHONE] = [`Install ${SITE_NAME} on Android`, `Install ${SITE_NAME} on an iPhone`];
const DATA = [
  howTo(HOW_ANDROID, MOBILE_APP.available ? ANDROID_FILE : ANDROID_HOME),
  howTo(HOW_IPHONE, IPHONE),
  ...(MOBILE_APP.available ? [{ "@type": "MobileApplication", name: SITE_NAME, operatingSystem: "Android", applicationCategory: "BusinessApplication", softwareVersion: MOBILE_APP.version, fileSize: MOBILE_APP.size, downloadUrl: SITE_URL + MOBILE_APP.path, isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "BDT" } }] : []),
];

export default function Install() {
  return (
    <Page
      path="/install" name={NAME} title={`Install ${SITE_NAME} on Android and iPhone`} questions={QUESTIONS} data={DATA}
      lead="Your group's record, one tap from your home screen. It is free, and you need no store account."
      top={
        <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
          <ul className="grid gap-3 text-lg font-medium sm:grid-cols-3">
            {[["#android", "Android"], ["#iphone", "iPhone and iPad"], ["#computer", "Computer"]].map(([href, label]) => (
              <li key={href}><a href={href} className="bg-card hover:bg-accent block rounded-xl border p-5 transition-colors">{label}</a></li>
            ))}
          </ul>
          <Phone className="mx-auto h-56 max-md:hidden" />
        </div>
      }
    >
      <Device id="android" title={HOW_ANDROID} badge={MOBILE_APP.available ? <Badge variant="success">Android app, version {MOBILE_APP.version}</Badge> : <Badge variant="warning">App file: coming soon</Badge>}
        intro={MOBILE_APP.available ? "Download the Android app from this site. It is not in Google Play yet, so Android asks you one extra question." : "Add the website to your home screen. It gets its own icon and opens without the browser bars. A separate Android app is on its way, and you will find it here."}>
        {MOBILE_APP.available ? (
          <>
            <Card>
              <CardContent className="space-y-6">
                <Button asChild size="lg"><a href={MOBILE_APP.path} download><Download aria-hidden /> Download for Android</a></Button>
                <dl className="grid gap-4 text-sm sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:gap-10">
                  {[["Version", MOBILE_APP.version], ["Size", MOBILE_APP.size], ["SHA-256", MOBILE_APP.sha256]].map(([label, value]) => (
                    <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium break-all">{value}</dd></div>
                  ))}
                </dl>
              </CardContent>
            </Card>
            <Steps items={ANDROID_FILE} />
            <p className="max-w-prose leading-relaxed"><strong>Download it only from jointventure.space.</strong> Don&apos;t install a copy that someone sends you in a chat. The SHA-256 above is the fingerprint of the real file. If your copy has another one, delete it.</p>
            <div className="space-y-6">
              <h3 className="text-xl font-semibold">Don&apos;t want to install a file?</h3>
              <Steps items={ANDROID_HOME} />
            </div>
          </>
        ) : (
          <>
            <Steps items={ANDROID_HOME} />
            <p className="max-w-prose leading-relaxed"><strong>There is no app file to download today.</strong> If someone sends you one with our name on it, don&apos;t install it.</p>
          </>
        )}
      </Device>

      <Device id="iphone" title={HOW_IPHONE} badge={<Badge variant="warning">App Store: not out yet</Badge>} intro="There is no App Store version yet. Add the website to your home screen instead. It works like an app, and an iPad works the same way.">
        <Steps items={IPHONE} />
      </Device>

      <Device id="computer" title="Install on a computer" intro="Good for the treasurer, who types the most.">
        <Steps items={COMPUTER} />
      </Device>
    </Page>
  );
}

const Device = ({ id, title, badge, intro, children }: { id: string; title: string; badge?: ReactNode; intro: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="space-y-8">
    <div className="max-w-2xl space-y-3">
      {badge}
      <h2 id={id} className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{title}</h2>
      <p className="text-muted-foreground text-lg leading-relaxed">{intro}</p>
    </div>
    {children}
  </section>
);

const Steps = ({ items }: { items: Step[] }) => (
  <ol className={items.length === 4 ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-4" : "grid gap-4 md:grid-cols-3"}>
    {items.map(([name, text], i) => (
      <li key={name}>
        <Card className="h-full">
          <CardHeader>
            <span aria-hidden className="bg-primary text-primary-foreground mb-2 grid size-9 place-items-center rounded-md font-semibold">{i + 1}</span>
            <CardTitle>{name}</CardTitle>
            <CardDescription className="leading-relaxed">{text}</CardDescription>
          </CardHeader>
        </Card>
      </li>
    ))}
  </ol>
);
