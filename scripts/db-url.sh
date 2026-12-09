# Dipakai oleh skrip backup: pecah mysql://user:pass@host:port/db ke variabel untuk klien mysql.
# Password lewat MYSQL_PWD supaya tidak terlihat di daftar proses.
parse_db_url() {
  eval "$(node -e '
    const u = new URL(process.argv[1]);
    const q = (v) => "'"'"'" + v.replace(/'"'"'/g, "'"'"'\\'"'"''"'"'") + "'"'"'";
    console.log(`DB_HOST=${q(u.hostname)} DB_PORT=${q(u.port || "3306")} DB_USER=${q(decodeURIComponent(u.username))} MYSQL_PWD=${q(decodeURIComponent(u.password))} DB_NAME=${q(u.pathname.slice(1))}`);
  ' "$1")"
  export MYSQL_PWD
}
