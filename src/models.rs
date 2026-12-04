use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Voo {
    pub id: u32,
    pub codigo: String,
    pub origem: String,
    pub destino: String,
    pub lat_origem: f64,
    pub lon_origem: f64,
    pub lat_destino: f64,
    pub lon_destino: f64,
    pub data_partida: String,
    pub preco: f64,
    pub assentos_disponiveis: i32,
    pub ativo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Reserva {
    pub codigo_localizador: String,
    pub nome_passageiro: String,
    pub documento: String,
    pub voo_id: u32,
}

#[derive(Debug, Deserialize)]
pub struct NovaReservaPayload {
    pub voo_id: u32,
    pub nome_passageiro: String,
    pub documento: String,
}
