mod db;
mod models;

use models::{NovaReservaPayload, Reserva};
use rand::Rng;
use std::fs;
use tiny_http::{Header, Method, Response, Server, StatusCode};

fn gerar_localizador() -> String {
    const CHARSET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut rng = rand::thread_rng();
    (0..6)
        .map(|_| CHARSET[rng.gen_range(0..CHARSET.len())] as char)
        .collect()
}

fn json_header() -> Header {
    Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap()
}

fn responder_json(req: tiny_http::Request, status: u16, body: String) {
    let response = Response::from_string(body)
        .with_status_code(StatusCode(status))
        .with_header(json_header());
    let _ = req.respond(response);
}

const NOME_TAM_MIN: usize = 3;
const NOME_TAM_MAX: usize = 100;
const DOC_TAM_MIN: usize = 6;
const DOC_TAM_MAX: usize = 20;

// INC-002: nome com 3..=100 caracteres, ao menos uma letra, apenas letras, espaço, ' ’ - .
// (aceita acentos decompostos U+0300..U+036F). Barra também < > & " usados em HTML.
fn nome_valido(nome: &str) -> bool {
    let tam = nome.chars().count();
    tam >= NOME_TAM_MIN
        && tam <= NOME_TAM_MAX
        && nome.chars().any(|c| c.is_alphabetic())
        && nome.chars().all(|c| {
            c.is_alphabetic() || matches!(c, ' ' | '\'' | '\u{2019}' | '-' | '.' | '\u{0300}'..='\u{036F}')
        })
}

// INC-002: documento (CPF ou passaporte) com 6..=20 caracteres alfanuméricos, aceitando
// apenas os separadores usuais ' ' '.' '-' '/'. Não valida dígito verificador de CPF.
fn documento_valido(doc: &str) -> bool {
    let tam = doc.chars().filter(|c| c.is_ascii_alphanumeric()).count();
    tam >= DOC_TAM_MIN
        && tam <= DOC_TAM_MAX
        && doc
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '.' | '-' | '/'))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let db = db::inicializar_banco()?;
    let server = Server::http("0.0.0.0:8080").expect("Falha ao iniciar servidor na porta 8080");

    println!("=========================================================");
    println!("  AERO-3D RUST ENGINE | Servidor Web & API REST Ativos   ");
    println!("  Acesse no navegador: http://localhost:8080             ");
    println!("  Banco local vinculado: passagens.redb                  ");
    println!("=========================================================");

    for mut request in server.incoming_requests() {
        let url = request.url().to_string();
        let method = request.method().clone();

        match (method, url.as_str()) {
            // Servir arquivos estáticos da interface Web 3D
            (Method::Get, "/") | (Method::Get, "/index.html") => {
                let html = fs::read_to_string("static/index.html").unwrap_or_else(|_| "<h1>Erro: static/index.html nao encontrado</h1>".into());
                let header = Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..]).unwrap();
                let _ = request.respond(Response::from_string(html).with_header(header));
            }
            (Method::Get, "/style.css") => {
                let css = fs::read_to_string("static/style.css").unwrap_or_default();
                let header = Header::from_bytes(&b"Content-Type"[..], &b"text/css; charset=utf-8"[..]).unwrap();
                let _ = request.respond(Response::from_string(css).with_header(header));
            }
            (Method::Get, "/app.js") => {
                let js = fs::read_to_string("static/app.js").unwrap_or_default();
                let header = Header::from_bytes(&b"Content-Type"[..], &b"application/javascript; charset=utf-8"[..]).unwrap();
                let _ = request.respond(Response::from_string(js).with_header(header));
            }

            // API REST: Listar voos
            (Method::Get, "/api/voos") => {
                match db::buscar_todos_voos(&db) {
                    // INC-001: expõe apenas rotas ativas; o formato do JSON (array de Voo) não muda
                    Ok(voos) => {
                        let ativos: Vec<_> = voos.into_iter().filter(|v| v.ativo).collect();
                        responder_json(request, 200, serde_json::to_string(&ativos).unwrap())
                    }
                    Err(e) => responder_json(request, 500, format!(r#"{{"erro":"{}"}}"#, e)),
                }
            }

            // API REST: Comprar passagem
            (Method::Post, "/api/reservas") => {
                let mut content = String::new();
                if request.as_reader().read_to_string(&mut content).is_err() {
                    responder_json(request, 400, r#"{"erro":"Corpo inválido"}"#.into());
                    continue;
                }

                let payload: NovaReservaPayload = match serde_json::from_str(&content) {
                    Ok(p) => p,
                    Err(_) => {
                        responder_json(request, 400, r#"{"erro":"JSON malformado"}"#.into());
                        continue;
                    }
                };

                // INC-002: valida e saneia (trim) a identificação do passageiro antes de tocar no banco
                let nome = payload.nome_passageiro.trim().to_string();
                let documento = payload.documento.trim().to_string();

                if nome.is_empty() || documento.is_empty() {
                    responder_json(request, 400, r#"{"erro":"Nome e documento do passageiro são obrigatórios"}"#.into());
                    continue;
                }
                if !nome_valido(&nome) {
                    responder_json(request, 400, r#"{"erro":"Nome do passageiro inválido"}"#.into());
                    continue;
                }
                if !documento_valido(&documento) {
                    responder_json(request, 400, r#"{"erro":"Documento inválido: informe CPF ou passaporte"}"#.into());
                    continue;
                }

                let mut voo = match db::obter_voo(&db, payload.voo_id) {
                    Ok(Some(v)) => v,
                    _ => {
                        responder_json(request, 404, r#"{"erro":"Voo não encontrado"}"#.into());
                        continue;
                    }
                };

                // INC-001: impede compra direta via API em rota desativada
                if !voo.ativo {
                    responder_json(request, 409, r#"{"erro":"Voo inativo: rota desativada da malha aérea"}"#.into());
                    continue;
                }

                // INC-003: fronteira corrigida (< 0 -> <= 0); bloqueia no 0º assento e saldos já negativos
                if voo.assentos_disponiveis <= 0 {
                    responder_json(request, 409, r#"{"erro":"Voo lotado"}"#.into());
                    continue;
                }

                let localizador = gerar_localizador();
                let reserva = Reserva {
                    codigo_localizador: localizador.clone(),
                    nome_passageiro: nome,
                    documento,
                    voo_id: voo.id,
                };

                voo.assentos_disponiveis -= 1;
                let _ = db::salvar_voo(&db, &voo);
                let _ = db::salvar_reserva(&db, &reserva);

                responder_json(request, 201, serde_json::to_string(&reserva).unwrap());
            }

            // API REST: Listar reservas
            (Method::Get, "/api/reservas") => {
                match db::buscar_todas_reservas(&db) {
                    Ok(res) => responder_json(request, 200, serde_json::to_string(&res).unwrap()),
                    Err(e) => responder_json(request, 500, format!(r#"{{"erro":"{}"}}"#, e)),
                }
            }

            // API REST: Cancelar reserva (/api/reservas/XXXXXX)
            (Method::Delete, path) if path.starts_with("/api/reservas/") => {
                let loc = path.trim_start_matches("/api/reservas/").to_uppercase();
                match db::remover_reserva(&db, &loc) {
                    Ok(Some(reserva)) => {
                        if let Ok(Some(mut voo)) = db::obter_voo(&db, reserva.voo_id) {
                            voo.assentos_disponiveis += 1;
                            let _ = db::salvar_voo(&db, &voo);
                        }
                        responder_json(request, 200, r#"{"mensagem":"Reserva cancelada"}"#.into());
                    }
                    Ok(None) => responder_json(request, 404, r#"{"erro":"Localizador não encontrado"}"#.into()),
                    Err(e) => responder_json(request, 500, format!(r#"{{"erro":"{}"}}"#, e)),
                }
            }

            _ => responder_json(request, 404, r#"{"erro":"Rota não encontrada"}"#.into()),
        }
    }

    Ok(())
}
