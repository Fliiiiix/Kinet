// --- Kinet en anglais : le dictionnaire (06/12/2026) ---
// Clé : la phrase française exacte, passée à t() dans js/ ou écrite dans
// index.html. Valeur : sa traduction. Voir js/i18n.js pour le principe.
//   Pluriel (tn) : clé « singulier|pluriel », valeur [singulier, pluriel].
//   Contexte : clé « texte@@contexte ».
//   Phrase coupée par des balises (data-i18n dans index.html) : {0}, {1}…
//   à la place des éléments, dans le même ordre ou non.
// Rangé par section (scripts/i18n-merge.js remplace une section entière).
// tests/i18n-coverage.test.js vérifie que chaque texte a sa traduction, que
// les {variables} correspondent et qu'aucune traduction ne traîne sans usage.
//
// Ton : le tutoiement devient « you », phrases courtes, verbes d'action sur
// les boutons (« Rate », « Follow », « Add »), orthographe américaine, pas de
// tiret cadratin. Les noms des pages : Library, Watchlist, Upcoming, Friends,
// Profile ; À voir = Watchlist partout.

// @section Page de connexion (index.html #authContainer, js/auth.js)
kinetAddEn({
  "Ta grille, tes films, tes séries.": "Your scorecard, your films, your shows.",
  "Note chaque film sur 7 critères, suis tes séries épisode par épisode, compare avec tes amis.": "Rate every film on 7 criteria, follow your shows episode by episode, compare with your friends.",
  "Connecte-toi ou crée ton compte": "Sign in or create your account",
  "Continuer avec Google": "Continue with Google",
  "ou": "or",
  "ton@email.fr": "you@email.com",
  "Ton email": "Your email",
  "Recevoir mon lien de connexion": "Email me a sign-in link",
  "Gratuit, sans mot de passe, sans pub.": "Free, no password, no ads.",
  "Regarde tes mails": "Check your email",
  "Un lien de connexion vient de partir à {0}. Ouvre-le sur cet appareil. Pense à regarder dans les indésirables.": "A sign-in link is on its way to {0}. Open it on this device. Check your spam folder too.",
  "Renvoyer le lien": "Resend the link",
  "Changer d'email": "Use another email",
  "Entre ton email pour recevoir le lien.": "Enter your email to get the link.",
  "Envoi en cours…": "Sending…",
  "Erreur : {message}": "Error: {message}",
  "Erreur, réessaie": "Error, try again",
  "Lien renvoyé": "Link sent again",
  "SUPPRIMER": "DELETE",
  "Suppression indisponible : la migration 053 n'est pas encore appliquée.": "Deletion unavailable: migration 053 hasn't been applied yet.",
  "Compte supprimé.": "Account deleted.",
});
// @end Page de connexion (index.html #authContainer, js/auth.js)

// @section Paramètres (index.html #settingsPage, js/settings.js)
kinetAddEn({
  "Langue": "Language",
  "Auto suit la langue de ton appareil": "Auto follows your device language",
  "Auto": "Auto",
  "Aucun : toutes les plateformes s’affichent sur tes affiches": "None: every platform shows on your posters",
  "Aucun pays de ce nom.": "No country by that name.",
  "Plateformes : {country}": "Platforms: {country}",
  "Visible avec ton lien, sans tes films privés ni tes commentaires": "Visible with your link, without your private films or comments",
  "Personne ne peut le voir": "Nobody can see it",
});
// @end Paramètres (index.html #settingsPage, js/settings.js)

// @section Pied de page et Partager Kinet (index.html #appFooter #shareOverlay, js/share.js)
kinetAddEn({
  "Partager": "Share",
  "Partager Kinet": "Share Kinet",
  "Fermer": "Close",
  "Copier": "Copy",
  "Scanne, ou copie le lien : Chrome et Edge proposent d'installer l'app direct depuis la page, sans store.": "Scan it, or copy the link: Chrome and Edge offer to install the app right from the page, no store needed.",
  "QR indisponible. Le lien reste juste en dessous.": "QR code unavailable. The link is right below.",
  "Lien copié": "Link copied",
  "Impossible de copier, sélectionne le lien à la main": "Couldn't copy, select the link by hand",
});
// @end Pied de page et Partager Kinet (index.html #appFooter #shareOverlay, js/share.js)

// @fin
kinetI18nReady();
