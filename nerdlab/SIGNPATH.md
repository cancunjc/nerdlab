# Firmar NerdLab con SignPath (Windows / Authenticode)

El workflow `.github/workflows/nerdlab-release.yml` está preparado para firmar `nerdlab.exe`
y `NerdLab-setup.exe` con [SignPath](https://signpath.io) cuando estén configurados
los secrets. Sin ellos, el workflow publica los binarios sin firmar y lo avisa en el
resumen de la ejecución.

## 1. Alta en SignPath (una vez)

1. Crear cuenta/organización en SignPath y solicitar el plan de código abierto
   (SignPath Foundation) si aplica. La aprobación es manual por parte de SignPath.
2. Instalar la **SignPath GitHub App** en la cuenta `cancunjc` y darle acceso al
   repositorio `cancunjc/nerdlab`.
3. En SignPath, añadir el *trusted build system* **GitHub.com** a la organización y
   vincularlo al proyecto.
4. Crear un proyecto (slug sugerido `nerdlab`) con su política de firma
   (slug sugerido `test-signing` al principio; luego `release-signing`).
5. Crear dos **Artifact Configurations** en el proyecto y pegar el XML de:
   - slug `nerdlab-exe`: `.signpath/nerdlab-exe.xml`
   - slug `nerdlab-installer`: `.signpath/nerdlab-installer.xml`

   Ambos usan `<zip-file>` como raíz porque `actions/upload-artifact` empaqueta el
   archivo en un ZIP antes de enviarlo a SignPath.
6. Generar un **API token** de usuario con permiso de submitter en el proyecto y la
   política.

## 2. Secrets del repositorio de GitHub

En `Settings → Secrets and variables → Actions` de `cancunjc/nerdlab`:

| Secret | Obligatorio | Valor |
| --- | --- | --- |
| `SIGNPATH_API_TOKEN` | sí | token del paso anterior |
| `SIGNPATH_ORGANIZATION_ID` | sí | ID de la organización en SignPath |
| `SIGNPATH_PROJECT_SLUG` | no | por defecto `nerdlab` |
| `SIGNPATH_SIGNING_POLICY_SLUG` | no | por defecto `test-signing`; usar `release-signing` cuando SignPath la apruebe |
| `NERDLAB_UPDATE_KEY` | **sí** | clave que firma el manifiesto de actualización (`nerdlab-update.txt`): el contenido de `%USERPROFILE%\.nerdlab\update-signing.key` que crea `nerdlab\update-key.ps1`. Sin ella el workflow falla: el updater no instala releases sin firmar. No es de SignPath |
| `GITLAB_TOKEN` | no | token de GitLab para publicar también una copia de la release en GitLab |

En `Settings → Variables → Actions` (opcional, para GitLab):

| Variable | Defecto |
| --- | --- |
| `GITLAB_URL` | `https://gitlab.com` |
| `GITLAB_PROJECT` | `cancunjc/nerdlab` |

El proyecto GitLab debe ser **público** y tener el mismo código/tags que GitHub. El
updater lee GitHub; GitLab solo sirve si alguien apunta su `updater.json` ahí.
Si GitLab está en otro host, crear el proyecto con ese path o ajustar el workflow.

## 3. Cómo firma el release

Al pushear un tag `v*`:

1. Compila `nerdlab.exe` en release.
2. Si SignPath está configurado, sube `nerdlab.exe` como artifact, pide la firma
   (`artifact-configuration-slug: nerdlab-exe`) y reemplaza el exe por el firmado.
3. Arma `NerdLab-setup.exe` con el exe ya firmado dentro (y herdr-core empaquetado).
4. Si SignPath está configurado, firma también el instalador
   (`artifact-configuration-slug: nerdlab-installer`).
5. Calcula `nerdlab.exe.sha256` y `NerdLab-setup.exe.sha256` **de los archivos finales**.
6. Escribe y firma `nerdlab-update.txt` (`nerdlab\sign-update.ps1`, secret `NERDLAB_UPDATE_KEY`).
7. Crea la release de GitHub con los seis assets.
8. Si existe `GITLAB_TOKEN`, publica una copia de la release en GitLab con esos assets.

La primera vez con SignPath usar `SIGNPATH_SIGNING_POLICY_SLUG=test-signing` para
probar el circuito completo; cuando SignPath apruebe la política de release, cambiar
el secret a `release-signing`.

## Notas

- SignPath puede requerir aprobación manual de cada signing request; el workflow
  espera hasta 60 minutos (`wait-for-completion-timeout-in-seconds: 3600`).
- El archivo de configuración XML debe coincidir exactamente con el nombre del
  archivo dentro del ZIP (`nerdlab.exe`, `NerdLab-setup.exe`).
- Verificar la firma en Windows:
  `Get-AuthenticodeSignature .\NerdLab-setup.exe | Format-List Status, SignerCertificate`
