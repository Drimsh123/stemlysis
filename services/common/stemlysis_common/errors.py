class ConfigError(RuntimeError):
    """A required external service is not configured. Maps to HTTP 503."""
    def __init__(self, service: str):
        super().__init__(f"{service} is not configured yet")
        self.service = service

class NotFoundError(LookupError):
    pass

class InsufficientCreditsError(RuntimeError):
    pass

class ConflictError(RuntimeError):
    pass
