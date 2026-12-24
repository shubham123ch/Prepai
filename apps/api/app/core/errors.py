from fastapi import HTTPException, Request, status
from fastapi.responses import JSONResponse


class AppError(HTTPException):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(status_code=status_code, detail=message)
        self.code = code
        self.message = message


def error_response(request: Request, status_code: int, code: str, message: str) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "request_id": request_id,
            }
        },
    )


def not_implemented(phase: int, feature: str) -> AppError:
    return AppError(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        code=f"PHASE_{phase}_PENDING",
        message=f"{feature} is scheduled for Phase {phase} and is not yet implemented.",
    )
