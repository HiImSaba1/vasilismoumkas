CREATE TABLE IF NOT EXISTS client_publications (
 client_id CHAR(36) NOT NULL,
 kind ENUM('contract','portal','invoice') NOT NULL,
 revision INT UNSIGNED NOT NULL,
 stage ENUM('draft','published') NOT NULL,
 content JSON NOT NULL,
 previous_record JSON NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(client_id,kind,revision),
 FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
