; Crochets de l'installeur NSIS de PromptShot (bundle > windows > nsis > installerHooks).
; Inclus par le modèle NSIS de Tauri 2 (CLI 2.12) avant ses propres définitions.
;
; Icône propre des projets .pshot : le modèle associe l'extension via
;   !insertmacro APP_ASSOCIATE "pshot" "Projet PromptShot" ... "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0" ...
; (ProgID = bundle > fileAssociations[0].name). On remplace ensuite DefaultIcon par pshot.ico,
; copié dans $INSTDIR par bundle > resources. À la désinstallation, APP_UNASSOCIATE supprime la clé
; « Software\Classes\Projet PromptShot » entière (DefaultIcon compris) ; rien d'autre à nettoyer.
; SHELL_CONTEXT = HKCU en installation « currentUser » (SetShellVarContext current du modèle).

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHELL_CONTEXT "Software\Classes\Projet PromptShot\DefaultIcon" "" "$\"$INSTDIR\pshot.ico$\",0"
  ; SHCNE_ASSOCCHANGED, SHCNF_FLUSH : l'Explorateur recharge les icônes associées.
  System::Call "shell32::SHChangeNotify(i,i,i,i) (0x08000000, 0x1000, 0, 0)"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Filet de sécurité si la clé avait survécu (no-op sinon), puis rafraîchissement du shell.
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Projet PromptShot\DefaultIcon"
  System::Call "shell32::SHChangeNotify(i,i,i,i) (0x08000000, 0x1000, 0, 0)"
!macroend
