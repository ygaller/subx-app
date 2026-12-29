import { IconButton } from './parts.tsx';

/** Must stay true to what the server does. Change it together with anything that changes what is stored. */
export function Privacy({ onBack }: { onBack: () => void }) {
  return (
    <main className="privacy">
      <div className="bar"><IconButton icon="prev" label="Back" onClick={onBack} /><h1>What this app stores</h1></div>
      <p className="lead">If you sign in with sub-x, this app keeps your training plan so you can use it on all your devices. If you use it without an account, everything stays on your device and our server stores nothing about you. Our server never stores your password, or anything from Garmin.</p>
      <h2>Stored on our server, if you sign in</h2>
      <ul><li>Your workouts, your coach’s notes, and what changed in them</li><li>Your ticks, moved days and settings</li><li>Races you add</li><li>Your resting and maximum heart rate, if you enter them</li><li>When you sent a workout to your watch</li><li>Your calendar link, if you use it</li><li>An address for sending notifications to your phone, if you turn them on</li></ul>
      <p>Your coach’s notes are stored as written. If they mention an injury or anything else about your health, that is stored too.</p>
      <h2>Only on your device</h2>
      <ul><li>What keeps you signed in</li><li>A copy of your plan, so the app works offline</li><li>Your Garmin runs, if you load or import them: name, time, distance, and average and highest heart rate. Types that you choose for them stay here too. A file you import is read on your device and isn’t sent. Signing out removes the first two, and you choose whether your runs stay. If your session ends by itself, your runs stay.</li><li>Without an account, also your races, heart rates and settings</li></ul>
      <h2>Never stored on our server</h2>
      <ul><li>Your password. It goes from your device directly to sub-x’s sign-in service, run by Google.</li><li>Your email, phone number or sub-x profile</li><li>Your runs, their heart rate or anything else from Garmin</li></ul>
      <h2>Passes through, but isn’t kept</h2>
      <p>To load your plan, your device sends our server a sign-in pass that works for one hour. The server uses it to ask sub-x for your plan, then forgets it.</p>
      <p>If you load your Garmin runs, they pass through our server on their way from sub-x to your device, and nothing about them is kept.</p>
      <p>A backup is a file that you save yourself. It isn’t sent to us, and anyone who has it can read it.</p>
      <h2>Deleting your data</h2>
      <p>Choose Delete my data in Settings at any time. If you don’t use the app for six months, your data on our server is deleted automatically. Runs on a device stay there until you remove them, or until its browser clears them.</p>
      <h2>Who runs this app</h2>
      <p>This app is run by the GitHub user <a href="https://github.com/ygaller">ygaller</a>. It is unofficial and isn’t made by sub-x or Garmin.</p>
      <p>For questions, open an issue on the <a href="https://github.com/ygaller/subx-app/issues">Issues page</a>. Issues are public, so please don’t include personal details.</p>
    </main>
  );
}
