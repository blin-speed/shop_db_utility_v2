from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql://app_worker:dev_worker@localhost:5432/tailor_dev"
    session_secret: str = "change-me-to-a-long-random-secret"
    setup_token: str = "change-me-setup-token"
    rp_id: str = "localhost"
    rp_name: str = "Trayi Fashions"
    rp_origin: str = "http://localhost:8000"
    sketch_dir: str = "../local_sketches"
    cookie_secure: bool = False
    r2_endpoint_url: str = ""
    r2_bucket: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    age_recipient: str = ""


settings = Settings()
