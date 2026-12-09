# Workflow pre-deploy

Usar esta checklist antes de cerrar una tarea que prepare o implique un despliegue. Ejecutar los comandos desde la raíz del repositorio y en este orden; detenerse y corregir cualquier fallo antes de continuar.

1. [ ] `npm run typecheck`
2. [ ] `npm test`
3. [ ] `npm run build`
4. [ ] Revisar rápidamente el código fuente y los archivos que se desplegarán para detectar secretos accidentales: claves privadas, tokens, contraseñas, peppers o credenciales incrustadas. Excluir ejemplos deliberadamente demostrativos de `.env.example`; nunca mostrar valores secretos al informar resultados.
5. [ ] Confirmar que ningún secreto de producción se añadió a Git ni a variables `NEXT_PUBLIC_`; comprobar que App Hosting los recibe de Google Secret Manager.
6. [ ] Si el cambio afecta Firebase, ejecutar las verificaciones pertinentes con emuladores y comprobar las reglas efectivas antes de usar datos reales.

La inspección de secretos es una revisión, no una búsqueda ciega que vuelque credenciales en la terminal o en el informe. Si una comprobación no aplica, dejar constancia breve del motivo.
