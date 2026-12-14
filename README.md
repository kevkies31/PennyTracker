python -m http.server 8080

## Google sign-in setup

PennyTracker uses Google sign-in. These four accounts are approved to use the
application, and each one keeps its own financial data:

- mandeelegasann@gmail.com
- sungjinwoo095@gmail.com
- axceljordan23@gmail.com
- yhaponantonvincent@gmail.com

Expenses and allowances are stored under the signed-in Firebase uid:

```text
users/{uid}/expenses/{expenseId}
users/{uid}/allowances/{allowanceId}
```

Reserves, top-ups, school plans, closeouts, savings, and carry-forward values
stay inside that account's allowance documents. The old root-level `expenses`
and `allowances` collections are preserved but are no longer readable by the
application. No migration or reassignment of those records is performed.

In Firebase Console, select the existing `pennytracker-a5031` project:

1. Open **Authentication → Sign-in method**, enable **Google**, select a support
   email, and save. There is no email/password signup page.
2. Under **Authentication → Settings → Authorized domains**, add `localhost` for
   local testing and your actual deployed hostname (for example,
   `your-project.vercel.app`). Enter hostnames without `https://` or paths.
3. Open **Firestore Database → Rules**, replace the existing rules with the
   contents of [firestore.rules](firestore.rules), and publish. Alternatively,
   with the Firebase CLI installed and signed in to the correct project:

   ```sh
   firebase deploy --only firestore:rules --project pennytracker-a5031
   ```

The allowlist is checked in `js/auth-policy.js` and enforced by `firestore.rules`.
The rules allow access only to `users/{uid}` where `uid` equals the verified
Firebase session uid, and they reject records whose `ownerUid` does not match
that uid. The local rules file does not change the live database until
published. An old public rule such as `allow read, write: if true` must not
remain alongside it.

Open `login.html` or any tracker page through the local web server. Tracker
pages wait for authentication before starting their database listeners. Sign out
using the button at the bottom of the sidebar. Test all four approved accounts,
an unapproved account, and direct links to the four tracker pages while signed
out. Google sign-in must be completed manually by the account holder.

Run the unit tests with `npm test`. Run the Firestore security rules tests
against the emulator with `npm run test:rules` (requires Java). Expense
shortcuts saved on a device remain local to that browser, not to an account.

## Page motion

All five pages use brief CSS entrance animations, with matching tab and dialog
transitions. Device reduced-motion preferences disable animations and transitions.
There is no animation library, polling, or extra request involved. Motion does
not reduce Firestore reads or writes; the application remains a static site.

Firebase setup references:
- https://firebase.google.com/docs/auth/web/google-signin
- https://firebase.google.com/docs/auth/faq-and-troubleshooting
- https://firebase.google.com/docs/firestore/security/get-started
