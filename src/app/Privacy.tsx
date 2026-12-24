import { IconButton } from './parts.tsx';

/** Must stay true to what the server does. Change it together with anything that changes what is stored. */
export function Privacy({ onBack }: { onBack: () => void }) {
  return (
    <main className="privacy">
      <div className="bar"><IconButton icon="prev" label="Back" onClick={onBack} /><h1>What this app stores</h1></div>
      <p className="lead">This app keeps your training plan so you can use it on all your devices. It never stores your password, or anything from Garmin.</p>
      <h2>Stored on our server</h2>
      <ul><li>Your workouts, your coach’s notes, and what changed in them</li><li>Your ticks, moved days and settings</li><li>When you sent a workout to your watch</li><li>Your calendar link, if you use it</li><li>An address for sending notifications to your phone, if you turn them on</li></ul>
      <p>Your coach’s notes are stored as written. If they mention an injury or anything else about your health, that is stored too.</p>
      <h2>Only on your device</h2>
      <ul><li>What keeps you signed in</li><li>A copy of your plan, so the app works offline</li></ul>
      <h2>Never stored</h2>
      <ul><li>Your password. It goes from your device directly to sub-x’s sign-in service, run by Google.</li><li>Your email, phone number or sub-x profile</li><li>Your runs, heart rate or anything else from Garmin</li></ul>
      <h2>Passes through, but isn’t kept</h2>
      <p>To load your plan, your device sends our server a sign-in pass that works for one hour. The server uses it to ask sub-x for your plan, then forgets it.</p>
      <h2>Who can see your data</h2>
      <p>Each runner’s data is kept in a separate database, and other runners can’t open yours. The person who runs this app could technically see stored plans, but not which name or email they belong to, unless a coach’s note mentions it.</p>
      <p>The data is stored with Cloudflare, the company that hosts this app. We don’t sell it, share it or use it for advertising.</p>
      <h2>Deleting your data</h2>
      <p>Choose Delete my data in Settings at any time. If you don’t use the app for six months, your data is deleted automatically.</p>
      <h2>Who runs this app</h2>
      <p>This app is run by the GitHub user <a href="https://github.com/ygaller">ygaller</a>. It is unofficial and isn’t made by sub-x or Garmin.</p>
      <p>For questions, open an issue on the <a href="https://github.com/ygaller/subx-app/issues">Issues page</a>. Issues are public, so please don’t include personal details.</p>
    </main>
  );
}
