from typing import Optional
from uuid import UUID

from app.authentication import dashboard_user, require_dashboard_user
from app.database import get_db
from app.models import App, Memory, MemoryAccessLog, MemoryState, User
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

router = APIRouter(prefix="/api/v1/apps", tags=["apps"])

# Helper functions
def get_app_or_404(db: Session, app_id: UUID, principal: User | None = None) -> App:
    query = db.query(App).filter(App.id == app_id)
    if principal is not None:
        query = query.filter(App.owner_id == principal.id)
    app = query.first()
    if not app:
        raise HTTPException(status_code=404, detail="App not found")
    return app

# List all apps with filtering
@router.get("/")
async def list_apps(
    name: Optional[str] = None,
    is_active: Optional[bool] = None,
    sort_by: str = 'name',
    sort_direction: str = 'asc',
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: User | None = Depends(dashboard_user),
):
    memory_counts = db.query(Memory.app_id, func.count(Memory.id).label('memory_count')).filter(
        Memory.state.in_([MemoryState.active, MemoryState.paused, MemoryState.archived])
    )
    access_counts = db.query(
        MemoryAccessLog.app_id,
        func.count(func.distinct(MemoryAccessLog.memory_id)).label('access_count')
    ).join(Memory, Memory.id == MemoryAccessLog.memory_id)
    if principal is not None:
        memory_counts = memory_counts.filter(Memory.user_id == principal.id)
        access_counts = access_counts.filter(Memory.user_id == principal.id)
    memory_counts = memory_counts.group_by(Memory.app_id).subquery()
    access_counts = access_counts.group_by(MemoryAccessLog.app_id).subquery()

    # Base query
    query = db.query(
        App,
        func.coalesce(memory_counts.c.memory_count, 0).label('total_memories_created'),
        func.coalesce(access_counts.c.access_count, 0).label('total_memories_accessed')
    )

    # Join with subqueries
    query = query.outerjoin(
        memory_counts,
        App.id == memory_counts.c.app_id
    ).outerjoin(
        access_counts,
        App.id == access_counts.c.app_id
    )

    if principal is not None:
        query = query.filter(App.owner_id == principal.id)

    if name:
        query = query.filter(App.name.ilike(f"%{name}%"))

    if is_active is not None:
        query = query.filter(App.is_active == is_active)

    # Apply sorting
    if sort_by == 'name':
        sort_field = App.name
    elif sort_by == 'memories':
        sort_field = func.coalesce(memory_counts.c.memory_count, 0)
    elif sort_by == 'memories_accessed':
        sort_field = func.coalesce(access_counts.c.access_count, 0)
    else:
        sort_field = App.name  # default sort

    if sort_direction == 'desc':
        query = query.order_by(desc(sort_field))
    else:
        query = query.order_by(sort_field)

    total = query.count()
    apps = query.offset((page - 1) * page_size).limit(page_size).all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "apps": [
            {
                "id": app[0].id,
                "name": app[0].name,
                "is_active": app[0].is_active,
                "total_memories_created": app[1],
                "total_memories_accessed": app[2]
            }
            for app in apps
        ]
    }

# Get app details
@router.get("/{app_id}")
async def get_app_details(
    app_id: UUID,
    db: Session = Depends(get_db),
    principal: User | None = Depends(dashboard_user),
):
    app = get_app_or_404(db, app_id, principal)

    # Get memory access statistics
    access_stats = db.query(
        func.count(MemoryAccessLog.id).label("total_memories_accessed"),
        func.min(MemoryAccessLog.accessed_at).label("first_accessed"),
        func.max(MemoryAccessLog.accessed_at).label("last_accessed")
    ).join(Memory, Memory.id == MemoryAccessLog.memory_id).filter(MemoryAccessLog.app_id == app_id)
    created = db.query(Memory).filter(Memory.app_id == app_id)
    if principal is not None:
        access_stats = access_stats.filter(Memory.user_id == principal.id)
        created = created.filter(Memory.user_id == principal.id)
    access_stats = access_stats.first()

    return {
        "is_active": app.is_active,
        "total_memories_created": created.count(),
        "total_memories_accessed": access_stats.total_memories_accessed or 0,
        "first_accessed": access_stats.first_accessed,
        "last_accessed": access_stats.last_accessed
    }

# List memories created by app
@router.get("/{app_id}/memories")
async def list_app_memories(
    app_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: User | None = Depends(dashboard_user),
):
    get_app_or_404(db, app_id, principal)
    query = db.query(Memory).filter(
        Memory.app_id == app_id,
        Memory.state.in_([MemoryState.active, MemoryState.paused, MemoryState.archived])
    )
    if principal is not None:
        query = query.filter(Memory.user_id == principal.id)

    # Add eager loading for categories
    query = query.options(joinedload(Memory.categories))
    total = query.count()
    memories = query.order_by(Memory.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "memories": [
            {
                "id": memory.id,
                "content": memory.content,
                "created_at": memory.created_at,
                "state": memory.state.value,
                "app_id": memory.app_id,
                "categories": [category.name for category in memory.categories],
                "metadata_": memory.metadata_
            }
            for memory in memories
        ]
    }

# List memories accessed by app
@router.get("/{app_id}/accessed")
async def list_app_accessed_memories(
    app_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
    principal: User | None = Depends(dashboard_user),
):
    
    get_app_or_404(db, app_id, principal)
    # Get memories with access counts
    query = db.query(
        Memory,
        func.count(MemoryAccessLog.id).label("access_count")
    ).join(
        MemoryAccessLog,
        Memory.id == MemoryAccessLog.memory_id
    ).filter(
        MemoryAccessLog.app_id == app_id
    ).group_by(
        Memory.id
    ).order_by(
        desc("access_count")
    )

    if principal is not None:
        query = query.filter(Memory.user_id == principal.id)

    # Add eager loading for categories
    query = query.options(joinedload(Memory.categories))

    total = query.count()
    results = query.offset((page - 1) * page_size).limit(page_size).all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "memories": [
            {
                "memory": {
                    "id": memory.id,
                    "content": memory.content,
                    "created_at": memory.created_at,
                    "state": memory.state.value,
                    "app_id": memory.app_id,
                    "app_name": memory.app.name if memory.app else None,
                    "categories": [category.name for category in memory.categories],
                    "metadata_": memory.metadata_
                },
                "access_count": count
            }
            for memory, count in results
        ]
    }


@router.put("/{app_id}")
async def update_app_details(
    app_id: UUID,
    is_active: bool,
    db: Session = Depends(get_db),
    principal: User | None = Depends(dashboard_user),
):
    app = get_app_or_404(db, app_id, principal)
    app.is_active = is_active
    db.commit()
    return {"status": "success", "message": "Updated app details successfully"}


class RegisterAppRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=1000)


@router.post("/", status_code=201)
def register_app(request: RegisterAppRequest, db: Session = Depends(get_db),
                 principal: User = Depends(require_dashboard_user)):
    name = request.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Agent name is required")
    app = App(name=name, description=request.description, owner_id=principal.id)
    db.add(app)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="An agent with this name already exists") from error
    db.refresh(app)
    return {"id": app.id, "name": app.name, "description": app.description, "is_active": app.is_active}
