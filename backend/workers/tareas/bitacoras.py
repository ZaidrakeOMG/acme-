import asyncio
from workers.celery_app import celery_app
from workers.tareas import sesion_tarea
from services.formularios import cancelaciones, drive_archivo
async def avisar():
    async with sesion_tarea() as db:
        return await cancelaciones.avisos(db)
@celery_app.task(name="acma.avisar_cancelaciones")
def avisar_cancelaciones():
    return asyncio.run(avisar())

async def respaldar():
    async with sesion_tarea() as db:
        return await drive_archivo.procesar(db)

@celery_app.task(name="acma.respaldar_bitacoras")
def respaldar_bitacoras():
    return asyncio.run(respaldar())
