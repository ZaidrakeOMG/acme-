import asyncio
from workers.celery_app import celery_app
from workers.tareas import sesion_tarea
from services.formularios import cancelaciones
async def avisar():
    async with sesion_tarea() as db:
        return await cancelaciones.avisos(db)
@celery_app.task(name="acma.avisar_cancelaciones")
def avisar_cancelaciones():
    return asyncio.run(avisar())
