import DaylightBackground from "./DaylightBackground";
import EveningBackground from "./EveningBackground";
import MoonlightBackground from "./MoonlightBackground";

export default function CloudBackground({ theme = 'daylight' }) {
  if (theme === 'evening') {
    return <EveningBackground />;
  } else if (theme === 'moonlight') {
    return <MoonlightBackground />;
  } else {
    return <DaylightBackground />;
  }
}
