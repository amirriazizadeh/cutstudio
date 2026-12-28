import fs from 'fs';
import path from 'path';

const manifestPath = path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run "npx cap add android" first.');
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

const permissions = [
  '<uses-permission android:name="android.permission.INTERNET" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
];

const missingPerms = permissions.filter((p) => {
  const match = p.match(/android:name="([^"]+)"/);
  return match && !xml.includes(match[1]);
});

if (missingPerms.length > 0) {
  xml = xml.replace(
    '</manifest>',
    `    ${missingPerms.join('\n    ')}\n</manifest>`
  );
}

// Enable hardware acceleration and large heap for smooth video canvas rendering & MP4 export
if (!xml.includes('android:hardwareAccelerated=')) {
  xml = xml.replace('<application', '<application\n        android:hardwareAccelerated="true"');
}
if (!xml.includes('android:largeHeap=')) {
  xml = xml.replace('<application', '<application\n        android:largeHeap="true"');
}

// Set app label if still default
fs.writeFileSync(manifestPath, xml, 'utf8');
console.log('Configured AndroidManifest.xml with media, voiceover, hardwareAccel, and largeHeap settings.');
