export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      carrinho_config: {
        Row: {
          carrinhos_cursor: Json | null
          atualizado_em: string
          atualizado_por: string | null
          automacoes_alterado_por: string | null
          automacoes_ligadas: boolean
          automacoes_ligadas_em: string | null
          carrinhos_lidos_ate: string | null
          conferencia_erro: string | null
          conferido_em: string | null
          emails_teste: string[]
          id: number
          modo_teste: boolean
          modo_teste_alterado_em: string | null
          modo_teste_alterado_por: string | null
          pedidos_lidos_ate: string | null
          rodada_em: string | null
          rodada_trava_ate: string | null
          shopify_webhook_erro: string | null
          shopify_webhook_url: string | null
          shopify_webhooks: Json
          shopify_webhooks_em: string | null
          silencio_fim: string
          silencio_inicio: string
          ultimo_webhook_em: string | null
          validade_dias: number
          whatsapps_teste: string[]
        }
        Insert: {
          carrinhos_cursor?: Json | null
          atualizado_em?: string
          atualizado_por?: string | null
          automacoes_alterado_por?: string | null
          automacoes_ligadas?: boolean
          automacoes_ligadas_em?: string | null
          carrinhos_lidos_ate?: string | null
          conferencia_erro?: string | null
          conferido_em?: string | null
          emails_teste?: string[]
          id?: number
          modo_teste?: boolean
          modo_teste_alterado_em?: string | null
          modo_teste_alterado_por?: string | null
          pedidos_lidos_ate?: string | null
          rodada_em?: string | null
          rodada_trava_ate?: string | null
          shopify_webhook_erro?: string | null
          shopify_webhook_url?: string | null
          shopify_webhooks?: Json
          shopify_webhooks_em?: string | null
          silencio_fim?: string
          silencio_inicio?: string
          ultimo_webhook_em?: string | null
          validade_dias?: number
          whatsapps_teste?: string[]
        }
        Update: {
          carrinhos_cursor?: Json | null
          atualizado_em?: string
          atualizado_por?: string | null
          automacoes_alterado_por?: string | null
          automacoes_ligadas?: boolean
          automacoes_ligadas_em?: string | null
          carrinhos_lidos_ate?: string | null
          conferencia_erro?: string | null
          conferido_em?: string | null
          emails_teste?: string[]
          id?: number
          modo_teste?: boolean
          modo_teste_alterado_em?: string | null
          modo_teste_alterado_por?: string | null
          pedidos_lidos_ate?: string | null
          rodada_em?: string | null
          rodada_trava_ate?: string | null
          shopify_webhook_erro?: string | null
          shopify_webhook_url?: string | null
          shopify_webhooks?: Json
          shopify_webhooks_em?: string | null
          silencio_fim?: string
          silencio_inicio?: string
          ultimo_webhook_em?: string | null
          validade_dias?: number
          whatsapps_teste?: string[]
        }
        Relationships: []
      }
      carrinhos: {
        Row: {
          abandonado_em: string | null
          anonimizado_em: string | null
          abandono_avisado_em: string | null
          aceita_marketing: boolean | null
          atividade_em: string
          atualizado_em: string
          cidade: string | null
          cliente_id: string | null
          conversa_atendimento_id: string | null
          conversa_em: string | null
          conversa_por: string | null
          criado_em: string
          criado_na_shopify: string
          cupons: string[]
          email: string | null
          esgotado_avisado_em: string | null
          id: string
          ignorado_por: string | null
          imagens: Json
          itens: Json
          link_recuperacao: string | null
          nome: string | null
          nome_cliente: string | null
          origem: string
          pedido_numero: string | null
          pedido_shopify_id: string | null
          quantidade_itens: number
          recuperado_canal: Database["public"]["Enums"]["carrinho_canal"] | null
          recuperado_em: string | null
          recuperado_envio_id: string | null
          shopify_cart_token: string | null
          shopify_checkout_id: string
          shopify_customer_id: string | null
          shopify_token: string | null
          status: Database["public"]["Enums"]["carrinho_status"]
          status_em: string
          substituido_por: string | null
          subtotal: number
          total: number
          uf: string | null
          ultimo_clique_em: string | null
          valor_recuperado: number | null
          whatsapp: string | null
          whatsapp_invalido: boolean
        }
        Insert: {
          abandonado_em?: string | null
          anonimizado_em?: string | null
          abandono_avisado_em?: string | null
          aceita_marketing?: boolean | null
          atividade_em: string
          atualizado_em?: string
          cidade?: string | null
          cliente_id?: string | null
          conversa_atendimento_id?: string | null
          conversa_em?: string | null
          conversa_por?: string | null
          criado_em?: string
          criado_na_shopify: string
          cupons?: string[]
          email?: string | null
          esgotado_avisado_em?: string | null
          id?: string
          ignorado_por?: string | null
          imagens?: Json
          itens?: Json
          link_recuperacao?: string | null
          nome?: string | null
          nome_cliente?: string | null
          origem?: string
          pedido_numero?: string | null
          pedido_shopify_id?: string | null
          quantidade_itens?: number
          recuperado_canal?: Database["public"]["Enums"]["carrinho_canal"] | null
          recuperado_em?: string | null
          recuperado_envio_id?: string | null
          shopify_cart_token?: string | null
          shopify_checkout_id: string
          shopify_customer_id?: string | null
          shopify_token?: string | null
          status?: Database["public"]["Enums"]["carrinho_status"]
          status_em?: string
          substituido_por?: string | null
          subtotal?: number
          total?: number
          uf?: string | null
          ultimo_clique_em?: string | null
          valor_recuperado?: number | null
          whatsapp?: string | null
          whatsapp_invalido?: boolean
        }
        Update: {
          abandonado_em?: string | null
          anonimizado_em?: string | null
          abandono_avisado_em?: string | null
          aceita_marketing?: boolean | null
          atividade_em?: string
          atualizado_em?: string
          cidade?: string | null
          cliente_id?: string | null
          conversa_atendimento_id?: string | null
          conversa_em?: string | null
          conversa_por?: string | null
          criado_em?: string
          criado_na_shopify?: string
          cupons?: string[]
          email?: string | null
          esgotado_avisado_em?: string | null
          id?: string
          ignorado_por?: string | null
          imagens?: Json
          itens?: Json
          link_recuperacao?: string | null
          nome?: string | null
          nome_cliente?: string | null
          origem?: string
          pedido_numero?: string | null
          pedido_shopify_id?: string | null
          quantidade_itens?: number
          recuperado_canal?: Database["public"]["Enums"]["carrinho_canal"] | null
          recuperado_em?: string | null
          recuperado_envio_id?: string | null
          shopify_cart_token?: string | null
          shopify_checkout_id?: string
          shopify_customer_id?: string | null
          shopify_token?: string | null
          status?: Database["public"]["Enums"]["carrinho_status"]
          status_em?: string
          substituido_por?: string | null
          subtotal?: number
          total?: number
          uf?: string | null
          ultimo_clique_em?: string | null
          valor_recuperado?: number | null
          whatsapp?: string | null
          whatsapp_invalido?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "carrinhos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinhos_conversa_atendimento_id_fkey"
            columns: ["conversa_atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinhos_conversa_por_fkey"
            columns: ["conversa_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinhos_ignorado_por_fkey"
            columns: ["ignorado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinhos_recuperado_envio_id_fkey"
            columns: ["recuperado_envio_id"]
            isOneToOne: false
            referencedRelation: "carrinho_envios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinhos_substituido_por_fkey"
            columns: ["substituido_por"]
            isOneToOne: false
            referencedRelation: "carrinhos"
            referencedColumns: ["id"]
          },
        ]
      }
      carrinho_rotinas: {
        Row: {
          assunto: string | null
          atualizado_em: string
          canal: Database["public"]["Enums"]["carrinho_canal"]
          criado_em: string
          criado_por: string | null
          cupom: string | null
          espera_minutos: number
          id: string
          ligada: boolean
          ligada_em: string | null
          mensagem: string
          nome: string
          publico: string
          texto_botao: string | null
          titulo: string | null
          valor_minimo: number | null
        }
        Insert: {
          assunto?: string | null
          atualizado_em?: string
          canal: Database["public"]["Enums"]["carrinho_canal"]
          criado_em?: string
          criado_por?: string | null
          cupom?: string | null
          espera_minutos: number
          id?: string
          ligada?: boolean
          ligada_em?: string | null
          mensagem: string
          nome: string
          publico?: string
          texto_botao?: string | null
          titulo?: string | null
          valor_minimo?: number | null
        }
        Update: {
          assunto?: string | null
          atualizado_em?: string
          canal?: Database["public"]["Enums"]["carrinho_canal"]
          criado_em?: string
          criado_por?: string | null
          cupom?: string | null
          espera_minutos?: number
          id?: string
          ligada?: boolean
          ligada_em?: string | null
          mensagem?: string
          nome?: string
          publico?: string
          texto_botao?: string | null
          titulo?: string | null
          valor_minimo?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "carrinho_rotinas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      carrinho_envios: {
        Row: {
          incerto: boolean
          assunto: string | null
          canal: Database["public"]["Enums"]["carrinho_canal"]
          carrinho_id: string
          clicado_em: string | null
          cliques: number
          codigo: string
          criado_em: string
          destino: string | null
          enviado_em: string | null
          enviado_por: string | null
          html: string | null
          id: string
          manual: boolean
          mensagem: string | null
          motivo: string | null
          resend_email_id: string | null
          reservado_em: string | null
          rotina_id: string | null
          status: Database["public"]["Enums"]["carrinho_envio_status"]
          tentar_em: string | null
          tentativas: number
          teste: boolean
          wa_id: string | null
        }
        Insert: {
          incerto?: boolean
          assunto?: string | null
          canal: Database["public"]["Enums"]["carrinho_canal"]
          carrinho_id: string
          clicado_em?: string | null
          cliques?: number
          codigo?: string
          criado_em?: string
          destino?: string | null
          enviado_em?: string | null
          enviado_por?: string | null
          html?: string | null
          id?: string
          manual?: boolean
          mensagem?: string | null
          motivo?: string | null
          resend_email_id?: string | null
          reservado_em?: string | null
          rotina_id?: string | null
          status: Database["public"]["Enums"]["carrinho_envio_status"]
          tentar_em?: string | null
          tentativas?: number
          teste?: boolean
          wa_id?: string | null
        }
        Update: {
          incerto?: boolean
          assunto?: string | null
          canal?: Database["public"]["Enums"]["carrinho_canal"]
          carrinho_id?: string
          clicado_em?: string | null
          cliques?: number
          codigo?: string
          criado_em?: string
          destino?: string | null
          enviado_em?: string | null
          enviado_por?: string | null
          html?: string | null
          id?: string
          manual?: boolean
          mensagem?: string | null
          motivo?: string | null
          resend_email_id?: string | null
          reservado_em?: string | null
          rotina_id?: string | null
          status?: Database["public"]["Enums"]["carrinho_envio_status"]
          tentar_em?: string | null
          tentativas?: number
          teste?: boolean
          wa_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "carrinho_envios_carrinho_id_fkey"
            columns: ["carrinho_id"]
            isOneToOne: false
            referencedRelation: "carrinhos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinho_envios_enviado_por_fkey"
            columns: ["enviado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carrinho_envios_rotina_id_fkey"
            columns: ["rotina_id"]
            isOneToOne: false
            referencedRelation: "carrinho_rotinas"
            referencedColumns: ["id"]
          },
        ]
      }
      carrinho_pedidos: {
        Row: {
          carrinho_id: string | null
          cart_token: string | null
          checkout_token: string | null
          criado_em: string
          criado_na_shopify: string
          email: string | null
          numero: string | null
          pedido_shopify_id: string
          shopify_customer_id: string | null
          valor: number | null
          whatsapp: string | null
        }
        Insert: {
          carrinho_id?: string | null
          cart_token?: string | null
          checkout_token?: string | null
          criado_em?: string
          criado_na_shopify: string
          email?: string | null
          numero?: string | null
          pedido_shopify_id: string
          shopify_customer_id?: string | null
          valor?: number | null
          whatsapp?: string | null
        }
        Update: {
          carrinho_id?: string | null
          cart_token?: string | null
          checkout_token?: string | null
          criado_em?: string
          criado_na_shopify?: string
          email?: string | null
          numero?: string | null
          pedido_shopify_id?: string
          shopify_customer_id?: string | null
          valor?: number | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "carrinho_pedidos_carrinho_id_fkey"
            columns: ["carrinho_id"]
            isOneToOne: false
            referencedRelation: "carrinhos"
            referencedColumns: ["id"]
          },
        ]
      }
      email_config: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          automacoes_alterado_em: string | null
          automacoes_alterado_por: string | null
          automacoes_ligadas: boolean
          cota_diaria: number
          cota_mensal: number
          dominio: string | null
          dominio_status: string | null
          emails_teste: string[]
          id: number
          limite_contatos: number
          limite_frequencia_dias: number
          limite_segments: number
          modo_teste: boolean
          modo_teste_alterado_em: string | null
          modo_teste_alterado_por: string | null
          quem_recebe: string
          resend_conectado_em: string | null
          resend_erro: string | null
          resend_verificado_em: string | null
          reserva_testes: number
          responder_para: string | null
          rodape_empresa: string | null
          rotina_rodou_em: string | null
          rotina_trava_ate: string | null
          shopify_consentimento_ate: string | null
          shopify_consentimento_em: string | null
          shopify_conferido_em: string | null
          shopify_consentimento_erro: string | null
          shopify_webhook_id: string | null
          ultimo_webhook_em: string | null
          uso: Json | null
          uso_lido_em: string | null
          webhook_criado_em: string | null
          webhook_id: string | null
          webhook_url: string | null
        }
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          automacoes_alterado_em?: string | null
          automacoes_alterado_por?: string | null
          automacoes_ligadas?: boolean
          cota_diaria?: number
          cota_mensal?: number
          dominio?: string | null
          dominio_status?: string | null
          emails_teste?: string[]
          id?: number
          limite_contatos?: number
          limite_frequencia_dias?: number
          limite_segments?: number
          modo_teste?: boolean
          modo_teste_alterado_em?: string | null
          modo_teste_alterado_por?: string | null
          quem_recebe?: string
          resend_conectado_em?: string | null
          resend_erro?: string | null
          resend_verificado_em?: string | null
          reserva_testes?: number
          responder_para?: string | null
          rodape_empresa?: string | null
          rotina_rodou_em?: string | null
          rotina_trava_ate?: string | null
          shopify_consentimento_ate?: string | null
          shopify_consentimento_em?: string | null
          shopify_conferido_em?: string | null
          shopify_consentimento_erro?: string | null
          shopify_webhook_id?: string | null
          ultimo_webhook_em?: string | null
          uso?: Json | null
          uso_lido_em?: string | null
          webhook_criado_em?: string | null
          webhook_id?: string | null
          webhook_url?: string | null
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          automacoes_alterado_em?: string | null
          automacoes_alterado_por?: string | null
          automacoes_ligadas?: boolean
          cota_diaria?: number
          cota_mensal?: number
          dominio?: string | null
          dominio_status?: string | null
          emails_teste?: string[]
          id?: number
          limite_contatos?: number
          limite_frequencia_dias?: number
          limite_segments?: number
          modo_teste?: boolean
          modo_teste_alterado_em?: string | null
          modo_teste_alterado_por?: string | null
          quem_recebe?: string
          resend_conectado_em?: string | null
          resend_erro?: string | null
          resend_verificado_em?: string | null
          reserva_testes?: number
          responder_para?: string | null
          rodape_empresa?: string | null
          rotina_rodou_em?: string | null
          rotina_trava_ate?: string | null
          shopify_consentimento_ate?: string | null
          shopify_consentimento_em?: string | null
          shopify_conferido_em?: string | null
          shopify_consentimento_erro?: string | null
          shopify_webhook_id?: string | null
          ultimo_webhook_em?: string | null
          uso?: Json | null
          uso_lido_em?: string | null
          webhook_criado_em?: string | null
          webhook_id?: string | null
          webhook_url?: string | null
        }
        Relationships: []
      }
      email_contatos: {
        Row: {
          atualizado_em: string
          cliente_id: string
          consentimento: Database["public"]["Enums"]["email_consentimento"]
          consentimento_em: string | null
          consentimento_nota: string | null
          consentimento_origem: string | null
          consentimento_por: string | null
          descadastrado_em: string | null
          descadastro_origem: string | null
          resend_contato_id: string | null
          resend_criado_pelo_crm: boolean
          resend_email: string | null
          shopify_atualizado_em: string | null
          shopify_estado: string | null
          status: Database["public"]["Enums"]["email_status"]
          status_em: string | null
          status_email: string | null
        }
        Insert: {
          atualizado_em?: string
          cliente_id: string
          consentimento?: Database["public"]["Enums"]["email_consentimento"]
          consentimento_em?: string | null
          consentimento_nota?: string | null
          consentimento_origem?: string | null
          consentimento_por?: string | null
          descadastrado_em?: string | null
          descadastro_origem?: string | null
          resend_contato_id?: string | null
          resend_criado_pelo_crm?: boolean
          resend_email?: string | null
          shopify_atualizado_em?: string | null
          shopify_estado?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          status_em?: string | null
          status_email?: string | null
        }
        Update: {
          atualizado_em?: string
          cliente_id?: string
          consentimento?: Database["public"]["Enums"]["email_consentimento"]
          consentimento_em?: string | null
          consentimento_nota?: string | null
          consentimento_origem?: string | null
          consentimento_por?: string | null
          descadastrado_em?: string | null
          descadastro_origem?: string | null
          resend_contato_id?: string | null
          resend_criado_pelo_crm?: boolean
          resend_email?: string | null
          shopify_atualizado_em?: string | null
          shopify_estado?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          status_em?: string | null
          status_email?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_contatos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      email_supressoes: {
        Row: {
          criado_em: string
          email: string
          motivo: string
          origem: string | null
        }
        Insert: {
          criado_em?: string
          email: string
          motivo: string
          origem?: string | null
        }
        Update: {
          criado_em?: string
          email?: string
          motivo?: string
          origem?: string | null
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          assunto: string | null
          atualizado_em: string
          atualizado_por: string | null
          base: boolean
          criado_em: string
          criado_por: string | null
          design: Json
          html: string
          id: string
          nome: string
        }
        Insert: {
          assunto?: string | null
          atualizado_em?: string
          atualizado_por?: string | null
          base?: boolean
          criado_em?: string
          criado_por?: string | null
          design?: Json
          html?: string
          id?: string
          nome: string
        }
        Update: {
          assunto?: string | null
          atualizado_em?: string
          atualizado_por?: string | null
          base?: boolean
          criado_em?: string
          criado_por?: string | null
          design?: Json
          html?: string
          id?: string
          nome?: string
        }
        Relationships: []
      }
      email_rotinas: {
        Row: {
          agenda_dias: number[]
          agenda_hora: string | null
          assunto: string
          ativa: boolean
          ativada_em: string | null
          ativada_por: string | null
          atraso_minutos: number
          atualizado_em: string
          condicoes: Json
          criado_em: string
          criado_por: string | null
          gatilho: Database["public"]["Enums"]["email_gatilho"]
          html_congelado: string | null
          id: string
          janela_fim: string
          janela_inicio: string
          nome: string
          preview_texto: string | null
          template_id: string
          ultima_execucao_em: string | null
          ultima_varredura_em: string | null
        }
        Insert: {
          agenda_dias?: number[]
          agenda_hora?: string | null
          assunto: string
          ativa?: boolean
          ativada_em?: string | null
          ativada_por?: string | null
          atraso_minutos?: number
          atualizado_em?: string
          condicoes?: Json
          criado_em?: string
          criado_por?: string | null
          gatilho: Database["public"]["Enums"]["email_gatilho"]
          html_congelado?: string | null
          id?: string
          janela_fim?: string
          janela_inicio?: string
          nome: string
          preview_texto?: string | null
          template_id: string
          ultima_execucao_em?: string | null
          ultima_varredura_em?: string | null
        }
        Update: {
          agenda_dias?: number[]
          agenda_hora?: string | null
          assunto?: string
          ativa?: boolean
          ativada_em?: string | null
          ativada_por?: string | null
          atraso_minutos?: number
          atualizado_em?: string
          condicoes?: Json
          criado_em?: string
          criado_por?: string | null
          gatilho?: Database["public"]["Enums"]["email_gatilho"]
          html_congelado?: string | null
          id?: string
          janela_fim?: string
          janela_inicio?: string
          nome?: string
          preview_texto?: string | null
          template_id?: string
          ultima_execucao_em?: string | null
          ultima_varredura_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_rotinas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campanhas: {
        Row: {
          agendada_para: string | null
          assunto: string | null
          broadcast_conferido_em: string | null
          atualizado_em: string
          confirmada_em: string | null
          confirmada_por: string | null
          criado_em: string
          criado_por: string | null
          enviada_em: string | null
          erro: string | null
          filtro: Json
          html: string | null
          html_snapshot: string | null
          id: string
          iniciada_em: string | null
          modo_teste: boolean | null
          nome: string
          origem: Database["public"]["Enums"]["email_origem"]
          preview_texto: string | null
          publico_descricao: string | null
          remetente_email: string | null
          remetente_nome: string | null
          resend_broadcast_id: string | null
          resend_segment_id: string | null
          responder_para: string | null
          rotina_id: string | null
          rotina_manual: boolean
          segment_apagado_em: string | null
          status: Database["public"]["Enums"]["email_campanha_status"]
          template_id: string | null
          tentativas: number
          teste_enviado_em: string | null
          teste_enviado_para: string | null
          total_destinatarios: number | null
        }
        Insert: {
          agendada_para?: string | null
          assunto?: string | null
          broadcast_conferido_em?: string | null
          atualizado_em?: string
          confirmada_em?: string | null
          confirmada_por?: string | null
          criado_em?: string
          criado_por?: string | null
          enviada_em?: string | null
          erro?: string | null
          filtro?: Json
          html?: string | null
          html_snapshot?: string | null
          id?: string
          iniciada_em?: string | null
          modo_teste?: boolean | null
          nome: string
          origem?: Database["public"]["Enums"]["email_origem"]
          preview_texto?: string | null
          publico_descricao?: string | null
          remetente_email?: string | null
          remetente_nome?: string | null
          resend_broadcast_id?: string | null
          resend_segment_id?: string | null
          responder_para?: string | null
          rotina_id?: string | null
          rotina_manual?: boolean
          segment_apagado_em?: string | null
          status?: Database["public"]["Enums"]["email_campanha_status"]
          template_id?: string | null
          tentativas?: number
          teste_enviado_em?: string | null
          teste_enviado_para?: string | null
          total_destinatarios?: number | null
        }
        Update: {
          agendada_para?: string | null
          assunto?: string | null
          broadcast_conferido_em?: string | null
          atualizado_em?: string
          confirmada_em?: string | null
          confirmada_por?: string | null
          criado_em?: string
          criado_por?: string | null
          enviada_em?: string | null
          erro?: string | null
          filtro?: Json
          html?: string | null
          html_snapshot?: string | null
          id?: string
          iniciada_em?: string | null
          modo_teste?: boolean | null
          nome?: string
          origem?: Database["public"]["Enums"]["email_origem"]
          preview_texto?: string | null
          publico_descricao?: string | null
          remetente_email?: string | null
          remetente_nome?: string | null
          resend_broadcast_id?: string | null
          resend_segment_id?: string | null
          responder_para?: string | null
          rotina_id?: string | null
          rotina_manual?: boolean
          segment_apagado_em?: string | null
          status?: Database["public"]["Enums"]["email_campanha_status"]
          template_id?: string | null
          tentativas?: number
          teste_enviado_em?: string | null
          teste_enviado_para?: string | null
          total_destinatarios?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "email_campanhas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campanhas_rotina_id_fkey"
            columns: ["rotina_id"]
            isOneToOne: false
            referencedRelation: "email_rotinas"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campanha_destinatarios: {
        Row: {
          campanha_id: string
          cliente_id: string | null
          email: string
          primeiro_nome: string | null
          resend_contato_id: string | null
          sincronizado_em: string | null
        }
        Insert: {
          campanha_id: string
          cliente_id?: string | null
          email: string
          primeiro_nome?: string | null
          resend_contato_id?: string | null
          sincronizado_em?: string | null
        }
        Update: {
          campanha_id?: string
          cliente_id?: string | null
          email?: string
          primeiro_nome?: string | null
          resend_contato_id?: string | null
          sincronizado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_campanha_destinatarios_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "email_campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campanha_destinatarios_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      email_rotina_fila: {
        Row: {
          agendado_para: string
          atualizado_em: string
          campanha_id: string | null
          cliente_id: string
          criado_em: string
          disparado_em: string
          email: string | null
          enviado_em: string | null
          id: string
          manual: boolean
          motivo: string | null
          referencia: string
          resend_email_id: string | null
          primeira_tentativa_em: string | null
          reservado_ate: string | null
          rotina_id: string
          status: Database["public"]["Enums"]["email_fila_status"]
          tentativas: number
        }
        Insert: {
          agendado_para: string
          atualizado_em?: string
          campanha_id?: string | null
          cliente_id: string
          criado_em?: string
          disparado_em: string
          email?: string | null
          enviado_em?: string | null
          id?: string
          manual?: boolean
          motivo?: string | null
          referencia?: string
          resend_email_id?: string | null
          primeira_tentativa_em?: string | null
          reservado_ate?: string | null
          rotina_id: string
          status?: Database["public"]["Enums"]["email_fila_status"]
          tentativas?: number
        }
        Update: {
          agendado_para?: string
          atualizado_em?: string
          campanha_id?: string | null
          cliente_id?: string
          criado_em?: string
          disparado_em?: string
          email?: string | null
          enviado_em?: string | null
          id?: string
          manual?: boolean
          motivo?: string | null
          referencia?: string
          resend_email_id?: string | null
          primeira_tentativa_em?: string | null
          reservado_ate?: string | null
          rotina_id?: string
          status?: Database["public"]["Enums"]["email_fila_status"]
          tentativas?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_rotina_fila_rotina_id_fkey"
            columns: ["rotina_id"]
            isOneToOne: false
            referencedRelation: "email_rotinas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_rotina_fila_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_rotina_fila_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "email_campanhas"
            referencedColumns: ["id"]
          },
        ]
      }
      email_eventos: {
        Row: {
          campanha_id: string | null
          cliente_id: string | null
          criado_em: string
          email: string | null
          evento_id: string
          fila_id: string | null
          id: string
          link: string | null
          ocorrido_em: string
          payload: Json | null
          resend_email_id: string | null
          rotina_id: string | null
          teste: boolean
          tipo: Database["public"]["Enums"]["email_evento_tipo"]
        }
        Insert: {
          campanha_id?: string | null
          cliente_id?: string | null
          criado_em?: string
          email?: string | null
          evento_id: string
          fila_id?: string | null
          id?: string
          link?: string | null
          ocorrido_em: string
          payload?: Json | null
          resend_email_id?: string | null
          rotina_id?: string | null
          teste?: boolean
          tipo: Database["public"]["Enums"]["email_evento_tipo"]
        }
        Update: {
          campanha_id?: string | null
          cliente_id?: string | null
          criado_em?: string
          email?: string | null
          evento_id?: string
          fila_id?: string | null
          id?: string
          link?: string | null
          ocorrido_em?: string
          payload?: Json | null
          resend_email_id?: string | null
          rotina_id?: string | null
          teste?: boolean
          tipo?: Database["public"]["Enums"]["email_evento_tipo"]
        }
        Relationships: [
          {
            foreignKeyName: "email_eventos_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "email_campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_eventos_rotina_id_fkey"
            columns: ["rotina_id"]
            isOneToOne: false
            referencedRelation: "email_rotinas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_eventos_fila_id_fkey"
            columns: ["fila_id"]
            isOneToOne: false
            referencedRelation: "email_rotina_fila"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_eventos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      atendimento_eventos: {
        Row: {
          atendimento_id: string
          autor_id: string | null
          criado_em: string
          id: string
          para_id: string | null
          status: Database["public"]["Enums"]["status_atendimento"] | null
          texto: string | null
          tipo: string
        }
        Insert: {
          atendimento_id: string
          autor_id?: string | null
          criado_em?: string
          id?: string
          para_id?: string | null
          status?: Database["public"]["Enums"]["status_atendimento"] | null
          texto?: string | null
          tipo: string
        }
        Update: {
          atendimento_id?: string
          autor_id?: string | null
          criado_em?: string
          id?: string
          para_id?: string | null
          status?: Database["public"]["Enums"]["status_atendimento"] | null
          texto?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "atendimento_eventos_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimento_eventos_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimento_eventos_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimento_eventos_para_id_fkey"
            columns: ["para_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      atendimentos: {
        Row: {
          assinatura_nome: string | null
          atualizado_em: string
          contato_id: string
          criado_em: string
          id: string
          nao_lidas: number
          numero: number
          primeira_resposta_em: string | null
          resolvido_em: string | null
          responsavel_id: string | null
          status: Database["public"]["Enums"]["status_atendimento"]
          ultima_mensagem_direcao:
            | Database["public"]["Enums"]["direcao_mensagem"]
            | null
          ultima_mensagem_em: string | null
          ultima_mensagem_previa: string | null
        }
        Insert: {
          assinatura_nome?: string | null
          atualizado_em?: string
          contato_id: string
          criado_em?: string
          id?: string
          nao_lidas?: number
          numero?: never
          primeira_resposta_em?: string | null
          resolvido_em?: string | null
          responsavel_id?: string | null
          status?: Database["public"]["Enums"]["status_atendimento"]
          ultima_mensagem_direcao?:
            | Database["public"]["Enums"]["direcao_mensagem"]
            | null
          ultima_mensagem_em?: string | null
          ultima_mensagem_previa?: string | null
        }
        Update: {
          assinatura_nome?: string | null
          atualizado_em?: string
          contato_id?: string
          criado_em?: string
          id?: string
          nao_lidas?: number
          numero?: never
          primeira_resposta_em?: string | null
          resolvido_em?: string | null
          responsavel_id?: string | null
          status?: Database["public"]["Enums"]["status_atendimento"]
          ultima_mensagem_direcao?:
            | Database["public"]["Enums"]["direcao_mensagem"]
            | null
          ultima_mensagem_em?: string | null
          ultima_mensagem_previa?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "atendimentos_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimentos_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      atendimentos_etiquetas: {
        Row: {
          atendimento_id: string
          criado_em: string
          criado_por: string | null
          etiqueta_id: string
        }
        Insert: {
          atendimento_id: string
          criado_em?: string
          criado_por?: string | null
          etiqueta_id: string
        }
        Update: {
          atendimento_id?: string
          criado_em?: string
          criado_por?: string | null
          etiqueta_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "atendimentos_etiquetas_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimentos_etiquetas_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimentos_etiquetas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimentos_etiquetas_etiqueta_id_fkey"
            columns: ["etiqueta_id"]
            isOneToOne: false
            referencedRelation: "etiquetas_atendimento"
            referencedColumns: ["id"]
          },
        ]
      }
      atividades: {
        Row: {
          autor_id: string | null
          cliente_id: string | null
          criado_em: string
          dados: Json
          descricao: string
          id: string
          pedido_id: string | null
          tipo: string
        }
        Insert: {
          autor_id?: string | null
          cliente_id?: string | null
          criado_em?: string
          dados?: Json
          descricao: string
          id?: string
          pedido_id?: string | null
          tipo: string
        }
        Update: {
          autor_id?: string | null
          cliente_id?: string | null
          criado_em?: string
          dados?: Json
          descricao?: string
          id?: string
          pedido_id?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "atividades_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atividades_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atividades_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "atividades_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atividades_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atividades_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      campanha_envios: {
        Row: {
          campanha_id: string
          conversa_atendimento_id: string | null
          conversa_em: string | null
          conversa_por: string | null
          entregue_em: string | null
          enviada_em: string | null
          erro: string | null
          erro_codigo: number | null
          id: number
          lida_em: string | null
          nome: string | null
          proxima_tentativa_em: string | null
          reservado_em: string | null
          respondida_em: string | null
          resposta: string | null
          saiu_em: string | null
          status: Database["public"]["Enums"]["status_envio_campanha"]
          tentativas: number
          wa_id: string | null
          wamid: string | null
          whatsapp: string
        }
        Insert: {
          campanha_id: string
          conversa_atendimento_id?: string | null
          conversa_em?: string | null
          conversa_por?: string | null
          entregue_em?: string | null
          enviada_em?: string | null
          erro?: string | null
          erro_codigo?: number | null
          id?: never
          lida_em?: string | null
          nome?: string | null
          proxima_tentativa_em?: string | null
          reservado_em?: string | null
          respondida_em?: string | null
          resposta?: string | null
          saiu_em?: string | null
          status?: Database["public"]["Enums"]["status_envio_campanha"]
          tentativas?: number
          wa_id?: string | null
          wamid?: string | null
          whatsapp: string
        }
        Update: {
          campanha_id?: string
          conversa_atendimento_id?: string | null
          conversa_em?: string | null
          conversa_por?: string | null
          entregue_em?: string | null
          enviada_em?: string | null
          erro?: string | null
          erro_codigo?: number | null
          id?: never
          lida_em?: string | null
          nome?: string | null
          proxima_tentativa_em?: string | null
          reservado_em?: string | null
          respondida_em?: string | null
          resposta?: string | null
          saiu_em?: string | null
          status?: Database["public"]["Enums"]["status_envio_campanha"]
          tentativas?: number
          wa_id?: string | null
          wamid?: string | null
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "campanha_envios_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanha_envios_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "vw_campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanha_envios_conversa_atendimento_id_fkey"
            columns: ["conversa_atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanha_envios_conversa_atendimento_id_fkey"
            columns: ["conversa_atendimento_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanha_envios_conversa_por_fkey"
            columns: ["conversa_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      campanhas: {
        Row: {
          aprovada_em: string | null
          agendada_para: string | null
          decidir_envio: boolean
          horario_envio: string | null
          aguardar_ate: string | null
          atualizado_em: string
          botao_sair: boolean
          botao_texto: string | null
          botao_url: string | null
          concluida_em: string | null
          criado_em: string
          criado_por: string | null
          custo_meta: number | null
          custo_meta_em: string | null
          id: string
          imagem_path: string | null
          iniciada_em: string | null
          lista_id: string | null
          modelo_assinatura: string | null
          modelo_categoria: string | null
          modelo_id: string | null
          modelo_motivo: string | null
          modelo_nome: string | null
          modelo_status: string | null
          nome: string
          nome_padrao: string
          origem: string
          origem_descricao: string | null
          pausada_motivo: string | null
          processando_desde: string | null
          contatos_lidos: number
          repetidos: number
          rodape: string | null
          status: Database["public"]["Enums"]["status_campanha"]
          texto: string
          total: number
          ultimo_erro: string | null
        }
        Insert: {
          aprovada_em?: string | null
          agendada_para?: string | null
          decidir_envio?: boolean
          horario_envio?: string | null
          aguardar_ate?: string | null
          atualizado_em?: string
          botao_sair?: boolean
          botao_texto?: string | null
          botao_url?: string | null
          concluida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_meta?: number | null
          custo_meta_em?: string | null
          id?: string
          imagem_path?: string | null
          iniciada_em?: string | null
          lista_id?: string | null
          modelo_assinatura?: string | null
          modelo_categoria?: string | null
          modelo_id?: string | null
          modelo_motivo?: string | null
          modelo_nome?: string | null
          modelo_status?: string | null
          nome: string
          nome_padrao?: string
          origem: string
          origem_descricao?: string | null
          pausada_motivo?: string | null
          processando_desde?: string | null
          contatos_lidos?: number
          repetidos?: number
          rodape?: string | null
          status?: Database["public"]["Enums"]["status_campanha"]
          texto: string
          total?: number
          ultimo_erro?: string | null
        }
        Update: {
          aprovada_em?: string | null
          agendada_para?: string | null
          decidir_envio?: boolean
          horario_envio?: string | null
          aguardar_ate?: string | null
          atualizado_em?: string
          botao_sair?: boolean
          botao_texto?: string | null
          botao_url?: string | null
          concluida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_meta?: number | null
          custo_meta_em?: string | null
          id?: string
          imagem_path?: string | null
          iniciada_em?: string | null
          lista_id?: string | null
          modelo_assinatura?: string | null
          modelo_categoria?: string | null
          modelo_id?: string | null
          modelo_motivo?: string | null
          modelo_nome?: string | null
          modelo_status?: string | null
          nome?: string
          nome_padrao?: string
          origem?: string
          origem_descricao?: string | null
          pausada_motivo?: string | null
          processando_desde?: string | null
          contatos_lidos?: number
          repetidos?: number
          rodape?: string | null
          status?: Database["public"]["Enums"]["status_campanha"]
          texto?: string
          total?: number
          ultimo_erro?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campanhas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanhas_lista_id_fkey"
            columns: ["lista_id"]
            isOneToOne: false
            referencedRelation: "leads_listas"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_financeiras: {
        Row: {
          criado_em: string
          id: string
          natureza: Database["public"]["Enums"]["natureza_financeira"]
          nome: string
        }
        Insert: {
          criado_em?: string
          id?: string
          natureza: Database["public"]["Enums"]["natureza_financeira"]
          nome: string
        }
        Update: {
          criado_em?: string
          id?: string
          natureza?: Database["public"]["Enums"]["natureza_financeira"]
          nome?: string
        }
        Relationships: []
      }
      ceps_frete_vip: {
        Row: {
          cep_fim: string
          cep_inicio: string
          id: number
        }
        Insert: {
          cep_fim: string
          cep_inicio: string
          id?: never
        }
        Update: {
          cep_fim?: string
          cep_inicio?: string
          id?: never
        }
        Relationships: []
      }
      clientes: {
        Row: {
          anonimizado_em: string | null
          app_usuario_id: string | null
          atualizado_em: string
          bairro: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          cpf: string | null
          criado_em: string
          data_nascimento: string | null
          email: string | null
          id: string
          logradouro: string | null
          nome: string
          numero: string | null
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_cliente"]
          referencia: string | null
          shopify_customer_id: string | null
          tags: string[]
          uf: string | null
          vip: boolean
          whatsapp: string | null
        }
        Insert: {
          anonimizado_em?: string | null
          app_usuario_id?: string | null
          atualizado_em?: string
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string | null
          criado_em?: string
          data_nascimento?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          nome: string
          numero?: string | null
          observacoes?: string | null
          origem?: Database["public"]["Enums"]["origem_cliente"]
          referencia?: string | null
          shopify_customer_id?: string | null
          tags?: string[]
          uf?: string | null
          vip?: boolean
          whatsapp?: string | null
        }
        Update: {
          anonimizado_em?: string | null
          app_usuario_id?: string | null
          atualizado_em?: string
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string | null
          criado_em?: string
          data_nascimento?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          nome?: string
          numero?: string | null
          observacoes?: string | null
          origem?: Database["public"]["Enums"]["origem_cliente"]
          referencia?: string | null
          shopify_customer_id?: string | null
          tags?: string[]
          uf?: string | null
          vip?: boolean
          whatsapp?: string | null
        }
        Relationships: []
      }
      configuracoes: {
        Row: {
          atualizado_em: string
          chave_pix: string | null
          frete_vip_arquivo: string | null
          frete_vip_importado_em: string | null
          frete_vip_valor: number
          influ_carencia_dias: number
          influ_comissao_padrao: number
          influ_desconto_padrao: number
          influ_loja_url: string | null
          influ_nome_loja: string | null
          influ_regras: string | null
          influ_sincronizacao_erro: string | null
          influ_sincronizado_ate: string | null
          compras_sincronizado_ate: string | null
          compras_sincronizado_em: string | null
          compras_sincronizacao_erro: string | null
          compras_historico_completo: boolean
          colecoes_lidas_em: string | null
          influ_sincronizado_em: string | null
          id: number
          lotes_aviso_grupo: boolean
          mensagem_cobranca: string
          mensagem_pre_venda: string
          nome_loja: string
          nome_recebedor_pix: string | null
          whatsapp_assinatura: boolean
          whatsapp_comprovante: string | null
          whatsapp_leads_automatico: boolean
          whatsapp_loja: string | null
          whatsapp_nomes_assinatura: string[]
          whatsapp_rodizio: boolean
          whatsapp_rodizio_participantes: string[]
          whatsapp_rodizio_ultimo_id: string | null
          whatsapp_pasta_leads_id: string | null
          caixa_prazo_pagamento_dias: number
        }
        Insert: {
          atualizado_em?: string
          chave_pix?: string | null
          frete_vip_arquivo?: string | null
          frete_vip_importado_em?: string | null
          frete_vip_valor?: number
          influ_carencia_dias?: number
          influ_comissao_padrao?: number
          influ_desconto_padrao?: number
          influ_loja_url?: string | null
          influ_nome_loja?: string | null
          influ_regras?: string | null
          influ_sincronizacao_erro?: string | null
          influ_sincronizado_ate?: string | null
          compras_sincronizado_ate?: string | null
          compras_sincronizado_em?: string | null
          compras_sincronizacao_erro?: string | null
          compras_historico_completo?: boolean
          colecoes_lidas_em?: string | null
          influ_sincronizado_em?: string | null
          id?: number
          lotes_aviso_grupo?: boolean
          mensagem_cobranca?: string
          mensagem_pre_venda?: string
          nome_loja?: string
          nome_recebedor_pix?: string | null
          whatsapp_assinatura?: boolean
          whatsapp_comprovante?: string | null
          whatsapp_leads_automatico?: boolean
          whatsapp_loja?: string | null
          whatsapp_nomes_assinatura?: string[]
          whatsapp_rodizio?: boolean
          whatsapp_rodizio_participantes?: string[]
          whatsapp_rodizio_ultimo_id?: string | null
          whatsapp_pasta_leads_id?: string | null
          caixa_prazo_pagamento_dias?: number
        }
        Update: {
          atualizado_em?: string
          chave_pix?: string | null
          frete_vip_arquivo?: string | null
          frete_vip_importado_em?: string | null
          frete_vip_valor?: number
          influ_carencia_dias?: number
          influ_comissao_padrao?: number
          influ_desconto_padrao?: number
          influ_loja_url?: string | null
          influ_nome_loja?: string | null
          influ_regras?: string | null
          influ_sincronizacao_erro?: string | null
          influ_sincronizado_ate?: string | null
          compras_sincronizado_ate?: string | null
          compras_sincronizado_em?: string | null
          compras_sincronizacao_erro?: string | null
          compras_historico_completo?: boolean
          colecoes_lidas_em?: string | null
          influ_sincronizado_em?: string | null
          id?: number
          lotes_aviso_grupo?: boolean
          mensagem_cobranca?: string
          mensagem_pre_venda?: string
          nome_loja?: string
          nome_recebedor_pix?: string | null
          whatsapp_assinatura?: boolean
          whatsapp_comprovante?: string | null
          whatsapp_leads_automatico?: boolean
          whatsapp_loja?: string | null
          whatsapp_nomes_assinatura?: string[]
          whatsapp_rodizio?: boolean
          whatsapp_rodizio_participantes?: string[]
          whatsapp_rodizio_ultimo_id?: string | null
          whatsapp_pasta_leads_id?: string | null
          caixa_prazo_pagamento_dias?: number
        }
        Relationships: [
          {
            foreignKeyName: "configuracoes_whatsapp_pasta_leads_id_fkey"
            columns: ["whatsapp_pasta_leads_id"]
            isOneToOne: false
            referencedRelation: "leads_pastas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "configuracoes_whatsapp_pasta_leads_id_fkey"
            columns: ["whatsapp_pasta_leads_id"]
            isOneToOne: false
            referencedRelation: "vw_leads_pastas"
            referencedColumns: ["id"]
          },
        ]
      }
      contas_fixas: {
        Row: {
          ativa: boolean
          atualizado_em: string
          categoria: string
          criado_em: string
          descricao: string
          dia_vencimento: number
          fim_em: string | null
          finalidade: string | null
          fornecedor_id: string | null
          id: string
          inicio_em: string
          observacoes: string | null
          projeto: string
          valor: number
        }
        Insert: {
          ativa?: boolean
          atualizado_em?: string
          categoria?: string
          criado_em?: string
          descricao: string
          dia_vencimento: number
          fim_em?: string | null
          finalidade?: string | null
          fornecedor_id?: string | null
          id?: string
          inicio_em?: string
          observacoes?: string | null
          projeto?: string
          valor: number
        }
        Update: {
          ativa?: boolean
          atualizado_em?: string
          categoria?: string
          criado_em?: string
          descricao?: string
          dia_vencimento?: number
          fim_em?: string | null
          finalidade?: string | null
          fornecedor_id?: string | null
          id?: string
          inicio_em?: string
          observacoes?: string | null
          projeto?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "contas_fixas_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      contas_pagar: {
        Row: {
          atualizado_em: string
          categoria: string
          competencia: string
          conta_fixa_id: string | null
          criado_em: string
          descricao: string
          forma_pagamento: string | null
          fornecedor_id: string | null
          id: string
          observacoes: string | null
          pago_em: string | null
          status: Database["public"]["Enums"]["status_conta"]
          tipo: Database["public"]["Enums"]["tipo_conta"]
          valor: number
          valor_pago: number | null
          vencimento: string
        }
        Insert: {
          atualizado_em?: string
          categoria?: string
          competencia: string
          conta_fixa_id?: string | null
          criado_em?: string
          descricao: string
          forma_pagamento?: string | null
          fornecedor_id?: string | null
          id?: string
          observacoes?: string | null
          pago_em?: string | null
          status?: Database["public"]["Enums"]["status_conta"]
          tipo?: Database["public"]["Enums"]["tipo_conta"]
          valor: number
          valor_pago?: number | null
          vencimento: string
        }
        Update: {
          atualizado_em?: string
          categoria?: string
          competencia?: string
          conta_fixa_id?: string | null
          criado_em?: string
          descricao?: string
          forma_pagamento?: string | null
          fornecedor_id?: string | null
          id?: string
          observacoes?: string | null
          pago_em?: string | null
          status?: Database["public"]["Enums"]["status_conta"]
          tipo?: Database["public"]["Enums"]["tipo_conta"]
          valor?: number
          valor_pago?: number | null
          vencimento?: string
        }
        Relationships: [
          {
            foreignKeyName: "contas_pagar_conta_fixa_id_fkey"
            columns: ["conta_fixa_id"]
            isOneToOne: false
            referencedRelation: "contas_fixas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_pagar_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      contas_receber: {
        Row: {
          atualizado_em: string
          categoria: string
          competencia: string
          criado_em: string
          descricao: string
          forma_pagamento: string | null
          id: string
          observacoes: string | null
          pagador: string | null
          recebido_em: string | null
          status: Database["public"]["Enums"]["status_recebimento"]
          valor: number
          valor_recebido: number | null
          vencimento: string
        }
        Insert: {
          atualizado_em?: string
          categoria?: string
          competencia: string
          criado_em?: string
          descricao: string
          forma_pagamento?: string | null
          id?: string
          observacoes?: string | null
          pagador?: string | null
          recebido_em?: string | null
          status?: Database["public"]["Enums"]["status_recebimento"]
          valor: number
          valor_recebido?: number | null
          vencimento: string
        }
        Update: {
          atualizado_em?: string
          categoria?: string
          competencia?: string
          criado_em?: string
          descricao?: string
          forma_pagamento?: string | null
          id?: string
          observacoes?: string | null
          pagador?: string | null
          recebido_em?: string | null
          status?: Database["public"]["Enums"]["status_recebimento"]
          valor?: number
          valor_recebido?: number | null
          vencimento?: string
        }
        Relationships: []
      }
      etiquetas_atendimento: {
        Row: {
          cor: string
          criado_em: string
          criado_por: string | null
          id: string
          nome: string
        }
        Insert: {
          cor?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          nome: string
        }
        Update: {
          cor?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "etiquetas_atendimento_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_olist: {
        Row: {
          atualizado_em: string
          atualizando_desde: string | null
          disponivel: number
          erro: string | null
          id: number
          lido_em: string | null
          nome: string
          reservado: number
          saldo: number
          sku: string | null
        }
        Insert: {
          atualizado_em?: string
          atualizando_desde?: string | null
          disponivel?: number
          erro?: string | null
          id: number
          lido_em?: string | null
          nome?: string
          reservado?: number
          saldo?: number
          sku?: string | null
        }
        Update: {
          atualizado_em?: string
          atualizando_desde?: string | null
          disponivel?: number
          erro?: string | null
          id?: number
          lido_em?: string | null
          nome?: string
          reservado?: number
          saldo?: number
          sku?: string | null
        }
        Relationships: []
      }
      eventos_integracao: {
        Row: {
          criado_em: string
          entidade: string | null
          entidade_id: string | null
          id: string
          payload: Json
          processado_em: string | null
          proxima_tentativa_em: string
          status: Database["public"]["Enums"]["status_evento"]
          tentativas: number
          tipo: string
          ultimo_erro: string | null
        }
        Insert: {
          criado_em?: string
          entidade?: string | null
          entidade_id?: string | null
          id?: string
          payload?: Json
          processado_em?: string | null
          proxima_tentativa_em?: string
          status?: Database["public"]["Enums"]["status_evento"]
          tentativas?: number
          tipo: string
          ultimo_erro?: string | null
        }
        Update: {
          criado_em?: string
          entidade?: string | null
          entidade_id?: string | null
          id?: string
          payload?: Json
          processado_em?: string | null
          proxima_tentativa_em?: string
          status?: Database["public"]["Enums"]["status_evento"]
          tentativas?: number
          tipo?: string
          ultimo_erro?: string | null
        }
        Relationships: []
      }
      fornecedor_vendedores: {
        Row: {
          criado_em: string
          fornecedor_id: string
          vendedor_id: string
        }
        Insert: {
          criado_em?: string
          fornecedor_id: string
          vendedor_id: string
        }
        Update: {
          criado_em?: string
          fornecedor_id?: string
          vendedor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fornecedor_vendedores_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fornecedor_vendedores_vendedor_id_fkey"
            columns: ["vendedor_id"]
            isOneToOne: false
            referencedRelation: "vendedores"
            referencedColumns: ["id"]
          },
        ]
      }
      fornecedores: {
        Row: {
          ativo: boolean
          atualizado_em: string
          cidade: string | null
          cnpj: string | null
          criado_em: string
          email: string | null
          id: string
          nome: string
          observacoes: string | null
          razao_social: string | null
          site: string | null
          telefone: string | null
          uf: string | null
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          cidade?: string | null
          cnpj?: string | null
          criado_em?: string
          email?: string | null
          id?: string
          nome: string
          observacoes?: string | null
          razao_social?: string | null
          site?: string | null
          telefone?: string | null
          uf?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          cidade?: string | null
          cnpj?: string | null
          criado_em?: string
          email?: string | null
          id?: string
          nome?: string
          observacoes?: string | null
          razao_social?: string | null
          site?: string | null
          telefone?: string | null
          uf?: string | null
        }
        Relationships: []
      }
      frase_do_dia_vistas: {
        Row: {
          dia: string
          ip: string
          perfil_id: string
          visto_em: string
        }
        Insert: {
          dia: string
          ip: string
          perfil_id: string
          visto_em?: string
        }
        Update: {
          dia?: string
          ip?: string
          perfil_id?: string
          visto_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "frase_do_dia_vistas_perfil_id_fkey"
            columns: ["perfil_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      cobrancas_pix: {
        Row: {
          atualizado_em: string
          bandeira: string | null
          consultado_em: string | null
          copia_e_cola: string | null
          criado_em: string
          detalhe: string | null
          expira_em: string | null
          final_cartao: string | null
          id: string
          link_mp: string | null
          meio: string
          mp_pagamento_id: string | null
          pago_em: string | null
          parcelas: number | null
          pedido_id: string
          qr_code_base64: string | null
          status: string
          valor: number
          valor_cobrado: number | null
          valor_pago: number | null
        }
        Insert: {
          atualizado_em?: string
          bandeira?: string | null
          consultado_em?: string | null
          copia_e_cola?: string | null
          criado_em?: string
          detalhe?: string | null
          expira_em?: string | null
          final_cartao?: string | null
          id?: string
          link_mp?: string | null
          meio?: string
          mp_pagamento_id?: string | null
          pago_em?: string | null
          parcelas?: number | null
          pedido_id: string
          qr_code_base64?: string | null
          status?: string
          valor: number
          valor_cobrado?: number | null
          valor_pago?: number | null
        }
        Update: {
          atualizado_em?: string
          bandeira?: string | null
          consultado_em?: string | null
          copia_e_cola?: string | null
          criado_em?: string
          detalhe?: string | null
          expira_em?: string | null
          final_cartao?: string | null
          id?: string
          link_mp?: string | null
          meio?: string
          mp_pagamento_id?: string | null
          pago_em?: string | null
          parcelas?: number | null
          pedido_id?: string
          qr_code_base64?: string | null
          status?: string
          valor?: number
          valor_cobrado?: number | null
          valor_pago?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cobrancas_pix_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cobrancas_pix_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      influenciador_contatos: {
        Row: {
          autor_id: string | null
          canal: string
          criado_em: string
          etapa: Database["public"]["Enums"]["etapa_prospeccao"]
          feito_em: string
          id: string
          nota: string | null
          prospecto_id: string
          resposta: string
          retornar_em: string | null
        }
        Insert: {
          autor_id?: string | null
          canal: string
          criado_em?: string
          etapa: Database["public"]["Enums"]["etapa_prospeccao"]
          feito_em?: string
          id?: string
          nota?: string | null
          prospecto_id: string
          resposta: string
          retornar_em?: string | null
        }
        Update: {
          autor_id?: string | null
          canal?: string
          criado_em?: string
          etapa?: Database["public"]["Enums"]["etapa_prospeccao"]
          feito_em?: string
          id?: string
          nota?: string | null
          prospecto_id?: string
          resposta?: string
          retornar_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_contatos_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_contatos_prospecto_id_fkey"
            columns: ["prospecto_id"]
            isOneToOne: false
            referencedRelation: "influenciador_prospectos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_contatos_prospecto_id_fkey"
            columns: ["prospecto_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciador_prospectos"
            referencedColumns: ["id"]
          },
        ]
      }
      influenciador_pagamentos: {
        Row: {
          ajuste: number
          ajuste_motivo: string | null
          chave_pix: string | null
          comissoes: number
          criado_em: string
          criado_por: string | null
          id: string
          influenciador_id: string
          observacoes: string | null
          pago_em: string
          total: number
          vendas: number
        }
        Insert: {
          ajuste?: number
          ajuste_motivo?: string | null
          chave_pix?: string | null
          comissoes?: number
          criado_em?: string
          criado_por?: string | null
          id?: string
          influenciador_id: string
          observacoes?: string | null
          pago_em?: string
          vendas?: number
        }
        Update: {
          ajuste?: number
          ajuste_motivo?: string | null
          chave_pix?: string | null
          comissoes?: number
          criado_em?: string
          criado_por?: string | null
          id?: string
          influenciador_id?: string
          observacoes?: string | null
          pago_em?: string
          vendas?: number
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_pagamentos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_pagamentos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_pagamentos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciadores"
            referencedColumns: ["id"]
          },
        ]
      }
      influenciador_prospectos: {
        Row: {
          atualizado_em: string
          audiencia: string | null
          criado_em: string
          criado_por: string | null
          email: string | null
          etapa: Database["public"]["Enums"]["etapa_prospeccao"]
          id: string
          influenciador_id: string | null
          instagram: string | null
          lista: string | null
          nicho: string | null
          nome: string | null
          observacoes: string | null
          potencial: string | null
          responsavel_id: string | null
          retornar_em: string | null
          seguidores: number | null
          whatsapp: string | null
        }
        Insert: {
          atualizado_em?: string
          audiencia?: string | null
          criado_em?: string
          criado_por?: string | null
          email?: string | null
          etapa?: Database["public"]["Enums"]["etapa_prospeccao"]
          id?: string
          influenciador_id?: string | null
          instagram?: string | null
          lista?: string | null
          nicho?: string | null
          nome?: string | null
          observacoes?: string | null
          potencial?: string | null
          responsavel_id?: string | null
          retornar_em?: string | null
          seguidores?: number | null
          whatsapp?: string | null
        }
        Update: {
          atualizado_em?: string
          audiencia?: string | null
          criado_em?: string
          criado_por?: string | null
          email?: string | null
          etapa?: Database["public"]["Enums"]["etapa_prospeccao"]
          id?: string
          influenciador_id?: string | null
          instagram?: string | null
          lista?: string | null
          nicho?: string | null
          nome?: string | null
          observacoes?: string | null
          potencial?: string | null
          responsavel_id?: string | null
          retornar_em?: string | null
          seguidores?: number | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_prospectos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      influenciador_vendas: {
        Row: {
          alerta: string | null
          atualizado_em: string
          base: number
          bloqueada: boolean
          comissao: number
          criado_em: string
          cupom: string
          desconto: number
          dia: string
          frete: number
          id: string
          influenciador_id: string
          liberar_em: string
          origem: string
          pagamento_id: string | null
          pedido_cancelado: boolean
          pedido_em: string
          pedido_id: string | null
          pedido_numero: string | null
          percentual: number
          shopify_order_id: string
          status: Database["public"]["Enums"]["status_comissao"]
          status_financeiro: string | null
          valor_pedido: number
        }
        Insert: {
          alerta?: string | null
          atualizado_em?: string
          base?: number
          bloqueada?: boolean
          comissao?: number
          criado_em?: string
          cupom: string
          desconto?: number
          frete?: number
          id?: string
          influenciador_id: string
          liberar_em: string
          origem?: string
          pagamento_id?: string | null
          pedido_cancelado?: boolean
          pedido_em: string
          pedido_id?: string | null
          pedido_numero?: string | null
          percentual: number
          shopify_order_id: string
          status?: Database["public"]["Enums"]["status_comissao"]
          status_financeiro?: string | null
          valor_pedido?: number
        }
        Update: {
          alerta?: string | null
          atualizado_em?: string
          base?: number
          bloqueada?: boolean
          comissao?: number
          criado_em?: string
          cupom?: string
          desconto?: number
          frete?: number
          id?: string
          influenciador_id?: string
          liberar_em?: string
          origem?: string
          pagamento_id?: string | null
          pedido_cancelado?: boolean
          pedido_em?: string
          pedido_id?: string | null
          pedido_numero?: string | null
          percentual?: number
          shopify_order_id?: string
          status?: Database["public"]["Enums"]["status_comissao"]
          status_financeiro?: string | null
          valor_pedido?: number
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_vendas_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pagamento_id_fkey"
            columns: ["pagamento_id"]
            isOneToOne: false
            referencedRelation: "influenciador_pagamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      influenciadores: {
        Row: {
          acesso_criado_em: string | null
          atualizado_em: string
          chave_pix: string | null
          comissao_percentual: number
          contar_desde: string
          criado_em: string
          criado_por: string | null
          cupom: string
          cupom_conferido_em: string | null
          cupom_detalhe: string | null
          cupom_situacao: string
          desconto_percentual: number
          documento: string | null
          email: string
          id: string
          instagram: string | null
          nome: string
          nome_recebedor: string | null
          observacoes: string | null
          shopify_desconto_id: string | null
          status: Database["public"]["Enums"]["status_influenciador"]
          tipo_chave_pix: string | null
          trocar_senha: boolean
          ultimo_acesso_em: string | null
          usuario_id: string | null
          whatsapp: string | null
        }
        Insert: {
          acesso_criado_em?: string | null
          atualizado_em?: string
          chave_pix?: string | null
          comissao_percentual: number
          contar_desde?: string
          criado_em?: string
          criado_por?: string | null
          cupom: string
          cupom_conferido_em?: string | null
          cupom_detalhe?: string | null
          cupom_situacao?: string
          desconto_percentual: number
          documento?: string | null
          email: string
          id?: string
          instagram?: string | null
          nome: string
          nome_recebedor?: string | null
          observacoes?: string | null
          shopify_desconto_id?: string | null
          status?: Database["public"]["Enums"]["status_influenciador"]
          tipo_chave_pix?: string | null
          trocar_senha?: boolean
          ultimo_acesso_em?: string | null
          usuario_id?: string | null
          whatsapp?: string | null
        }
        Update: {
          acesso_criado_em?: string | null
          atualizado_em?: string
          chave_pix?: string | null
          comissao_percentual?: number
          contar_desde?: string
          criado_em?: string
          criado_por?: string | null
          cupom?: string
          cupom_conferido_em?: string | null
          cupom_detalhe?: string | null
          cupom_situacao?: string
          desconto_percentual?: number
          documento?: string | null
          email?: string
          id?: string
          instagram?: string | null
          nome?: string
          nome_recebedor?: string | null
          observacoes?: string | null
          shopify_desconto_id?: string | null
          status?: Database["public"]["Enums"]["status_influenciador"]
          tipo_chave_pix?: string | null
          trocar_senha?: boolean
          ultimo_acesso_em?: string | null
          usuario_id?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciadores_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      integracao_shopify: {
        Row: {
          atualizado_em: string
          client_id: string | null
          conectado_em: string | null
          conectado_por: string | null
          cotacao_em: string | null
          escopos: string | null
          id: number
          loja: string | null
          loja_nome: string | null
          token_expira_em: string | null
          ultimo_erro: string | null
          verificado_em: string | null
        }
        Insert: {
          atualizado_em?: string
          client_id?: string | null
          conectado_em?: string | null
          conectado_por?: string | null
          cotacao_em?: string | null
          escopos?: string | null
          id?: number
          loja?: string | null
          loja_nome?: string | null
          token_expira_em?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Update: {
          atualizado_em?: string
          client_id?: string | null
          conectado_em?: string | null
          conectado_por?: string | null
          cotacao_em?: string | null
          escopos?: string | null
          id?: number
          loja?: string | null
          loja_nome?: string | null
          token_expira_em?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integracao_shopify_conectado_por_fkey"
            columns: ["conectado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      integracao_mercado_pago: {
        Row: {
          atualizado_em: string
          cartao_acrescimo: number
          cartao_ativo: boolean
          cartao_parcelas_max: number
          conectado_em: string | null
          conectado_por: string | null
          conta_email: string | null
          conta_id: string | null
          conta_nome: string | null
          id: number
          notificacao_recebida_em: string | null
          public_key: string | null
          ultimo_erro: string | null
          verificado_em: string | null
        }
        Insert: {
          atualizado_em?: string
          cartao_acrescimo?: number
          cartao_ativo?: boolean
          cartao_parcelas_max?: number
          conectado_em?: string | null
          conectado_por?: string | null
          conta_email?: string | null
          conta_id?: string | null
          conta_nome?: string | null
          id?: number
          notificacao_recebida_em?: string | null
          public_key?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Update: {
          atualizado_em?: string
          cartao_acrescimo?: number
          cartao_ativo?: boolean
          cartao_parcelas_max?: number
          conectado_em?: string | null
          conectado_por?: string | null
          conta_email?: string | null
          conta_id?: string | null
          conta_nome?: string | null
          id?: number
          notificacao_recebida_em?: string | null
          public_key?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integracao_mercado_pago_conectado_por_fkey"
            columns: ["conectado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      integracao_marketplace: {
        Row: {
          access_expira_em: string | null
          access_token: string | null
          atualizado_em: string
          autorizacao_expira_em: string | null
          canal: string
          client_id: string | null
          conectado_em: string | null
          conectado_por: string | null
          conta_id: string | null
          conta_nome: string | null
          notificacao_recebida_em: string | null
          refresh_expira_em: string | null
          refresh_token: string | null
          ultimo_erro: string | null
          verificado_em: string | null
        }
        Insert: {
          access_expira_em?: string | null
          access_token?: string | null
          atualizado_em?: string
          autorizacao_expira_em?: string | null
          canal: string
          client_id?: string | null
          conectado_em?: string | null
          conectado_por?: string | null
          conta_id?: string | null
          conta_nome?: string | null
          notificacao_recebida_em?: string | null
          refresh_expira_em?: string | null
          refresh_token?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Update: {
          access_expira_em?: string | null
          access_token?: string | null
          atualizado_em?: string
          autorizacao_expira_em?: string | null
          canal?: string
          client_id?: string | null
          conectado_em?: string | null
          conectado_por?: string | null
          conta_id?: string | null
          conta_nome?: string | null
          notificacao_recebida_em?: string | null
          refresh_expira_em?: string | null
          refresh_token?: string | null
          ultimo_erro?: string | null
          verificado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integracao_marketplace_conectado_por_fkey"
            columns: ["conectado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      integracao_olist: {
        Row: {
          access_expira_em: string | null
          access_token: string | null
          atualizado_em: string
          conectado_em: string | null
          conectado_por: string | null
          id: number
          refresh_expira_em: string | null
          refresh_token: string | null
          sincronizado_ate: string | null
          sincronizando_desde: string | null
          ultima_sincronizacao: string | null
          ultimo_erro: string | null
          erro_estoque: string | null
          erro_estoque_em: string | null
          renovando_token_desde: string | null
          cancelamentos_desde: string | null
          cancelamentos_conferidos_ate: string | null
        }
        Insert: {
          access_expira_em?: string | null
          access_token?: string | null
          atualizado_em?: string
          conectado_em?: string | null
          conectado_por?: string | null
          id?: number
          refresh_expira_em?: string | null
          refresh_token?: string | null
          sincronizado_ate?: string | null
          sincronizando_desde?: string | null
          ultima_sincronizacao?: string | null
          ultimo_erro?: string | null
          erro_estoque?: string | null
          erro_estoque_em?: string | null
          renovando_token_desde?: string | null
          cancelamentos_desde?: string | null
          cancelamentos_conferidos_ate?: string | null
        }
        Update: {
          access_expira_em?: string | null
          access_token?: string | null
          atualizado_em?: string
          conectado_em?: string | null
          conectado_por?: string | null
          id?: number
          refresh_expira_em?: string | null
          refresh_token?: string | null
          sincronizado_ate?: string | null
          sincronizando_desde?: string | null
          ultima_sincronizacao?: string | null
          ultimo_erro?: string | null
          erro_estoque?: string | null
          erro_estoque_em?: string | null
          renovando_token_desde?: string | null
          cancelamentos_desde?: string | null
          cancelamentos_conferidos_ate?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integracao_olist_conectado_por_fkey"
            columns: ["conectado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          busca: string | null
          criado_em: string
          dados: Json
          ddd: string | null
          email: string | null
          id: string
          linha: number
          lista_id: string
          nome: string | null
          whatsapp: string | null
        }
        Insert: {
          busca?: string | null
          criado_em?: string
          dados?: Json
          ddd?: string | null
          email?: string | null
          id?: string
          linha: number
          lista_id: string
          nome?: string | null
          whatsapp?: string | null
        }
        Update: {
          busca?: string | null
          criado_em?: string
          dados?: Json
          ddd?: string | null
          email?: string | null
          id?: string
          linha?: number
          lista_id?: string
          nome?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_lista_id_fkey"
            columns: ["lista_id"]
            isOneToOne: false
            referencedRelation: "leads_listas"
            referencedColumns: ["id"]
          },
        ]
      }
      leads_listas: {
        Row: {
          arquivo_nome: string | null
          atualizado_em: string
          coluna_email: string | null
          coluna_nome: string | null
          coluna_whatsapp: string | null
          colunas: Json
          com_email: number
          com_whatsapp: number
          criado_em: string
          criado_por: string | null
          ddds: Json
          id: string
          nome: string
          origem: string | null
          pasta_id: string
          sem_whatsapp_com_email: number
          status: Database["public"]["Enums"]["status_lista_leads"]
          total: number
        }
        Insert: {
          arquivo_nome?: string | null
          atualizado_em?: string
          coluna_email?: string | null
          coluna_nome?: string | null
          coluna_whatsapp?: string | null
          colunas?: Json
          com_email?: number
          com_whatsapp?: number
          criado_em?: string
          criado_por?: string | null
          ddds?: Json
          id?: string
          nome: string
          origem?: string | null
          pasta_id: string
          sem_whatsapp_com_email?: number
          status?: Database["public"]["Enums"]["status_lista_leads"]
          total?: number
        }
        Update: {
          arquivo_nome?: string | null
          atualizado_em?: string
          coluna_email?: string | null
          coluna_nome?: string | null
          coluna_whatsapp?: string | null
          colunas?: Json
          com_email?: number
          com_whatsapp?: number
          criado_em?: string
          criado_por?: string | null
          ddds?: Json
          id?: string
          nome?: string
          origem?: string | null
          pasta_id?: string
          sem_whatsapp_com_email?: number
          status?: Database["public"]["Enums"]["status_lista_leads"]
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "leads_listas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_listas_pasta_id_fkey"
            columns: ["pasta_id"]
            isOneToOne: false
            referencedRelation: "leads_pastas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_listas_pasta_id_fkey"
            columns: ["pasta_id"]
            isOneToOne: false
            referencedRelation: "vw_leads_pastas"
            referencedColumns: ["id"]
          },
        ]
      }
      leads_pastas: {
        Row: {
          atualizado_em: string
          contagem_pendente: boolean
          criado_em: string
          criado_por: string | null
          ddds: Json
          descricao: string | null
          id: string
          nome: string
          whatsapp_unicos: number
          whatsapp_validos: number
        }
        Insert: {
          atualizado_em?: string
          contagem_pendente?: boolean
          criado_em?: string
          criado_por?: string | null
          ddds?: Json
          descricao?: string | null
          id?: string
          nome: string
          whatsapp_unicos?: number
          whatsapp_validos?: number
        }
        Update: {
          atualizado_em?: string
          contagem_pendente?: boolean
          criado_em?: string
          criado_por?: string | null
          ddds?: Json
          descricao?: string | null
          id?: string
          nome?: string
          whatsapp_unicos?: number
          whatsapp_validos?: number
        }
        Relationships: [
          {
            foreignKeyName: "leads_pastas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      leads_resumo: {
        Row: {
          atualizado_em: string
          ddds: Json
          id: boolean
          pendente: boolean
          whatsapp_unicos: number
        }
        Insert: {
          atualizado_em?: string
          ddds?: Json
          id?: boolean
          pendente?: boolean
          whatsapp_unicos?: number
        }
        Update: {
          atualizado_em?: string
          ddds?: Json
          id?: boolean
          pendente?: boolean
          whatsapp_unicos?: number
        }
        Relationships: []
      }
      link_codigos: {
        Row: {
          codigo_hash: string
          confirmado_em: string | null
          criado_em: string
          expira_em: string
          id: string
          ip_hash: string | null
          tentativas: number
          whatsapp: string
        }
        Insert: {
          codigo_hash: string
          confirmado_em?: string | null
          criado_em?: string
          expira_em: string
          id?: string
          ip_hash?: string | null
          tentativas?: number
          whatsapp: string
        }
        Update: {
          codigo_hash?: string
          confirmado_em?: string | null
          criado_em?: string
          expira_em?: string
          id?: string
          ip_hash?: string | null
          tentativas?: number
          whatsapp?: string
        }
        Relationships: []
      }
      link_sessoes: {
        Row: {
          criado_em: string
          expira_em: string
          id: string
          token_hash: string
          usado_em: string
          whatsapp: string
        }
        Insert: {
          criado_em?: string
          expira_em: string
          id?: string
          token_hash: string
          usado_em?: string
          whatsapp: string
        }
        Update: {
          criado_em?: string
          expira_em?: string
          id?: string
          token_hash?: string
          usado_em?: string
          whatsapp?: string
        }
        Relationships: []
      }
      lote_alertas: {
        Row: {
          cerveja_id: string | null
          cerveja_nome: string
          criado_em: string
          criado_por: string | null
          dias: number
          evento_id: string | null
          faixa: string
          id: string
          lote: string
          lote_id: string | null
          olist_id: number | null
          quantidade: number | null
          sku: string | null
          teste: boolean
          validade: string
        }
        Insert: {
          cerveja_id?: string | null
          cerveja_nome: string
          criado_em?: string
          criado_por?: string | null
          dias: number
          evento_id?: string | null
          faixa: string
          id?: string
          lote: string
          lote_id?: string | null
          olist_id?: number | null
          quantidade?: number | null
          sku?: string | null
          teste?: boolean
          validade: string
        }
        Update: {
          cerveja_id?: string | null
          cerveja_nome?: string
          criado_em?: string
          criado_por?: string | null
          dias?: number
          evento_id?: string | null
          faixa?: string
          id?: string
          lote?: string
          lote_id?: string | null
          olist_id?: number | null
          quantidade?: number | null
          sku?: string | null
          teste?: boolean
          validade?: string
        }
        Relationships: [
          {
            foreignKeyName: "lote_alertas_cerveja_id_fkey"
            columns: ["cerveja_id"]
            isOneToOne: false
            referencedRelation: "lotes_cervejas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_alertas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_alertas_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos_integracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_alertas_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "lotes"
            referencedColumns: ["id"]
          },
        ]
      }
      lote_movimentos: {
        Row: {
          autor_id: string | null
          cerveja_id: string | null
          criado_em: string
          detalhes: Json
          estoque_antes: number | null
          estoque_depois: number | null
          id: number
          lote: string | null
          lote_id: string | null
          olist_id: number | null
          origem: string | null
          papel: string | null
          quantidade: number | null
          saldo: number | null
          sku: string | null
          tipo: string
        }
        Insert: {
          autor_id?: string | null
          cerveja_id?: string | null
          criado_em?: string
          detalhes?: Json
          estoque_antes?: number | null
          estoque_depois?: number | null
          id?: never
          lote?: string | null
          lote_id?: string | null
          olist_id?: number | null
          origem?: string | null
          papel?: string | null
          quantidade?: number | null
          saldo?: number | null
          sku?: string | null
          tipo: string
        }
        Update: {
          autor_id?: string | null
          cerveja_id?: string | null
          criado_em?: string
          detalhes?: Json
          estoque_antes?: number | null
          estoque_depois?: number | null
          id?: never
          lote?: string | null
          lote_id?: string | null
          olist_id?: number | null
          origem?: string | null
          papel?: string | null
          quantidade?: number | null
          saldo?: number | null
          sku?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "lote_movimentos_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_movimentos_cerveja_id_fkey"
            columns: ["cerveja_id"]
            isOneToOne: false
            referencedRelation: "lotes_cervejas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_movimentos_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "lotes"
            referencedColumns: ["id"]
          },
        ]
      }
      lote_tratativas: {
        Row: {
          alerta_id: string
          autor_id: string
          criado_em: string
          evento_id: string | null
          id: string
          texto: string
        }
        Insert: {
          alerta_id: string
          autor_id?: string
          criado_em?: string
          evento_id?: string | null
          id?: string
          texto: string
        }
        Update: {
          alerta_id?: string
          autor_id?: string
          criado_em?: string
          evento_id?: string | null
          id?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "lote_tratativas_alerta_id_fkey"
            columns: ["alerta_id"]
            isOneToOne: false
            referencedRelation: "lote_alertas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_tratativas_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_tratativas_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos_integracao"
            referencedColumns: ["id"]
          },
        ]
      }
      lotes: {
        Row: {
          atualizado_em: string
          cerveja_id: string
          criado_em: string
          criado_por: string | null
          faixa_avisada: string | null
          id: string
          lote: string
          quantidade: number | null
          validade: string
        }
        Insert: {
          atualizado_em?: string
          cerveja_id: string
          criado_em?: string
          criado_por?: string | null
          faixa_avisada?: string | null
          id?: string
          lote: string
          quantidade?: number | null
          validade: string
        }
        Update: {
          atualizado_em?: string
          cerveja_id?: string
          criado_em?: string
          criado_por?: string | null
          faixa_avisada?: string | null
          id?: string
          lote?: string
          quantidade?: number | null
          validade?: string
        }
        Relationships: [
          {
            foreignKeyName: "lotes_cerveja_id_fkey"
            columns: ["cerveja_id"]
            isOneToOne: false
            referencedRelation: "lotes_cervejas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      lotes_balancos: {
        Row: {
          autor_id: string | null
          caixa_vip: number
          caixa_vip_a_caminho: number
          cerveja_id: string | null
          concluido_em: string | null
          contagem: Json
          criado_em: string
          envio_iniciado_em: string | null
          erro: string | null
          estoque_antes: number | null
          estoque_crm_antes: number | null
          estoque_depois: number | null
          id: number
          id_lancamento: number | null
          nome: string | null
          observacao: string | null
          olist_id: number
          sku: string | null
          soma_antes: number | null
          status: string
          total: number
        }
        Insert: {
          autor_id?: string | null
          caixa_vip?: number
          caixa_vip_a_caminho?: number
          cerveja_id?: string | null
          concluido_em?: string | null
          contagem: Json
          criado_em?: string
          envio_iniciado_em?: string | null
          erro?: string | null
          estoque_antes?: number | null
          estoque_crm_antes?: number | null
          estoque_depois?: number | null
          id?: number
          id_lancamento?: number | null
          nome?: string | null
          observacao?: string | null
          olist_id: number
          sku?: string | null
          soma_antes?: number | null
          status?: string
          total: number
        }
        Update: {
          autor_id?: string | null
          caixa_vip?: number
          caixa_vip_a_caminho?: number
          cerveja_id?: string | null
          concluido_em?: string | null
          contagem?: Json
          criado_em?: string
          envio_iniciado_em?: string | null
          erro?: string | null
          estoque_antes?: number | null
          estoque_crm_antes?: number | null
          estoque_depois?: number | null
          id?: number
          id_lancamento?: number | null
          nome?: string | null
          observacao?: string | null
          olist_id?: number
          sku?: string | null
          soma_antes?: number | null
          status?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "lotes_balancos_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_balancos_cerveja_id_fkey"
            columns: ["cerveja_id"]
            isOneToOne: false
            referencedRelation: "lotes_cervejas"
            referencedColumns: ["id"]
          },
        ]
      }
      lotes_cancelamentos: {
        Row: {
          atualizado_em: string
          aviso_evento_id: string | null
          canal: string
          data_pedido: string | null
          destinos: Json | null
          detectado_em: string
          devolucao_iniciada_em: string | null
          devolucao_pedida_em: string | null
          devolucao_por: string | null
          devolvido_em: string | null
          ecommerce: string | null
          em_transito_desde: string | null
          em_transito_por: string | null
          erro: string | null
          erro_em: string | null
          estoques: Json | null
          id: string
          itens: Json | null
          itens_lidos_em: string | null
          numero: number | null
          numero_ecommerce: string | null
          pedido_id: number
          resolvido_em: string | null
          sem_devolucao_motivo: string | null
          sem_devolucao_por: string | null
          status: string
          teste: boolean
          ultimo_aviso_evento_id: string | null
          ultimo_aviso_status: string | null
          valor: number | null
        }
        Insert: {
          atualizado_em?: string
          aviso_evento_id?: string | null
          canal: string
          data_pedido?: string | null
          destinos?: Json | null
          detectado_em?: string
          devolucao_iniciada_em?: string | null
          devolucao_pedida_em?: string | null
          devolucao_por?: string | null
          devolvido_em?: string | null
          ecommerce?: string | null
          em_transito_desde?: string | null
          em_transito_por?: string | null
          erro?: string | null
          erro_em?: string | null
          estoques?: Json | null
          id?: string
          itens?: Json | null
          itens_lidos_em?: string | null
          numero?: number | null
          numero_ecommerce?: string | null
          pedido_id: number
          resolvido_em?: string | null
          sem_devolucao_motivo?: string | null
          sem_devolucao_por?: string | null
          status?: string
          teste?: boolean
          ultimo_aviso_evento_id?: string | null
          ultimo_aviso_status?: string | null
          valor?: number | null
        }
        Update: {
          atualizado_em?: string
          aviso_evento_id?: string | null
          canal?: string
          data_pedido?: string | null
          destinos?: Json | null
          detectado_em?: string
          devolucao_iniciada_em?: string | null
          devolucao_pedida_em?: string | null
          devolucao_por?: string | null
          devolvido_em?: string | null
          ecommerce?: string | null
          em_transito_desde?: string | null
          em_transito_por?: string | null
          erro?: string | null
          erro_em?: string | null
          estoques?: Json | null
          id?: string
          itens?: Json | null
          itens_lidos_em?: string | null
          numero?: number | null
          numero_ecommerce?: string | null
          pedido_id?: number
          resolvido_em?: string | null
          sem_devolucao_motivo?: string | null
          sem_devolucao_por?: string | null
          status?: string
          teste?: boolean
          ultimo_aviso_evento_id?: string | null
          ultimo_aviso_status?: string | null
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "lotes_cancelamentos_aviso_evento_id_fkey"
            columns: ["aviso_evento_id"]
            isOneToOne: false
            referencedRelation: "eventos_integracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_cancelamentos_devolucao_por_fkey"
            columns: ["devolucao_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_cancelamentos_em_transito_por_fkey"
            columns: ["em_transito_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_cancelamentos_sem_devolucao_por_fkey"
            columns: ["sem_devolucao_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lotes_cancelamentos_ultimo_aviso_evento_id_fkey"
            columns: ["ultimo_aviso_evento_id"]
            isOneToOne: false
            referencedRelation: "eventos_integracao"
            referencedColumns: ["id"]
          },
        ]
      }
      lotes_cervejas: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          estoque_lido_em: string | null
          estoque_olist: number | null
          estoque_origem: string | null
          foto_url: string | null
          id: string
          leitura_erro: string | null
          leitura_erro_em: string | null
          nome: string
          olist_id: number
          releitura_pedida_em: string | null
          sku: string
        }
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          estoque_lido_em?: string | null
          estoque_olist?: number | null
          estoque_origem?: string | null
          foto_url?: string | null
          id?: string
          leitura_erro?: string | null
          leitura_erro_em?: string | null
          nome: string
          olist_id: number
          releitura_pedida_em?: string | null
          sku: string
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          estoque_lido_em?: string | null
          estoque_olist?: number | null
          estoque_origem?: string | null
          foto_url?: string | null
          id?: string
          leitura_erro?: string | null
          leitura_erro_em?: string | null
          nome?: string
          olist_id?: number
          releitura_pedida_em?: string | null
          sku?: string
        }
        Relationships: [
          {
            foreignKeyName: "lotes_cervejas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_alertas: {
        Row: {
          chave: string
          criado_em: string
          criado_por: string | null
          detalhes: Json
          evento_id: string | null
          id: string
          link: string | null
          recurso: string | null
          tipo: string
          titulo: string
        }
        Insert: {
          chave: string
          criado_em?: string
          criado_por?: string | null
          detalhes?: Json
          evento_id?: string | null
          id?: string
          link?: string | null
          recurso?: string | null
          tipo: string
          titulo: string
        }
        Update: {
          chave?: string
          criado_em?: string
          criado_por?: string | null
          detalhes?: Json
          evento_id?: string | null
          id?: string
          link?: string | null
          recurso?: string | null
          tipo?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "ml_alertas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ml_alertas_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "eventos_integracao"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_avisos_prejuizo: {
        Row: {
          criado_em: string
          criado_por: string | null
          enviado_em: string | null
          erro: string | null
          id: string
          mensagem: string
          numero: string
          status: string
          tentativas: number
          teste: boolean
          venda_id: number | null
        }
        Insert: {
          criado_em?: string
          criado_por?: string | null
          enviado_em?: string | null
          erro?: string | null
          id?: string
          mensagem: string
          numero: string
          status?: string
          tentativas?: number
          teste?: boolean
          venda_id?: number | null
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          enviado_em?: string | null
          erro?: string | null
          id?: string
          mensagem?: string
          numero?: string
          status?: string
          tentativas?: number
          teste?: boolean
          venda_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ml_avisos_prejuizo_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ml_avisos_prejuizo_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "ml_vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_casos: {
        Row: {
          aberto: boolean
          aberto_em: string
          atualizado_ml_em: string | null
          chave: string
          claim_id: number | null
          cobertura: boolean
          comprador: string | null
          conferido_em: string | null
          conferido_pendencias: string[] | null
          conferido_por: string | null
          criado_em: string
          criado_por: string | null
          desfecho: string
          devolucao_destino: string | null
          devolucao_status: string | null
          dinheiro: string
          encerrado_em: string | null
          envio_id: number | null
          id: string
          liberacao_em: string | null
          liberado: boolean
          motivo: string | null
          nota: string | null
          origem: string
          pedido_id: number | null
          pendencias: string[]
          prazo: string | null
          produto: string
          produtos: string | null
          resolucao: string | null
          responsavel: string | null
          sincronizado_em: string
          texto_ml: string | null
          tipo: string
          titulo_ml: string | null
          unidades: number
          valor: number
          valor_devolvido: number
          valor_loja: number
          venda_id: number | null
        }
        Insert: {
          aberto?: boolean
          aberto_em: string
          atualizado_ml_em?: string | null
          chave: string
          claim_id?: number | null
          cobertura?: boolean
          comprador?: string | null
          conferido_em?: string | null
          conferido_pendencias?: string[] | null
          conferido_por?: string | null
          criado_em?: string
          criado_por?: string | null
          desfecho: string
          devolucao_destino?: string | null
          devolucao_status?: string | null
          dinheiro: string
          encerrado_em?: string | null
          envio_id?: number | null
          id?: string
          liberacao_em?: string | null
          liberado?: boolean
          motivo?: string | null
          nota?: string | null
          origem: string
          pedido_id?: number | null
          pendencias?: string[]
          prazo?: string | null
          produto: string
          produtos?: string | null
          resolucao?: string | null
          responsavel?: string | null
          sincronizado_em?: string
          texto_ml?: string | null
          tipo: string
          titulo_ml?: string | null
          unidades?: number
          valor?: number
          valor_devolvido?: number
          valor_loja?: number
          venda_id?: number | null
        }
        Update: {
          aberto?: boolean
          aberto_em?: string
          atualizado_ml_em?: string | null
          chave?: string
          claim_id?: number | null
          cobertura?: boolean
          comprador?: string | null
          conferido_em?: string | null
          conferido_pendencias?: string[] | null
          conferido_por?: string | null
          criado_em?: string
          criado_por?: string | null
          desfecho?: string
          devolucao_destino?: string | null
          devolucao_status?: string | null
          dinheiro?: string
          encerrado_em?: string | null
          envio_id?: number | null
          id?: string
          liberacao_em?: string | null
          liberado?: boolean
          motivo?: string | null
          nota?: string | null
          origem?: string
          pedido_id?: number | null
          pendencias?: string[]
          prazo?: string | null
          produto?: string
          produtos?: string | null
          resolucao?: string | null
          responsavel?: string | null
          sincronizado_em?: string
          texto_ml?: string | null
          tipo?: string
          titulo_ml?: string | null
          unidades?: number
          valor?: number
          valor_devolvido?: number
          valor_loja?: number
          venda_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ml_casos_conferido_por_fkey"
            columns: ["conferido_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ml_casos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_conferencia: {
        Row: {
          atualizadas_ate: string | null
          atualizado_em: string
          avisar_desde: string
          aviso_ativo: boolean
          aviso_numeros: string[]
          aviso_tolerancia: number
          casos_erro: string | null
          casos_lidos_ate: string | null
          casos_resumo_diario: boolean
          casos_sincronizado_em: string | null
          custo_extra_venda: number
          custo_flex: number
          custos_erro: string | null
          custos_lidos_em: string | null
          erro: string | null
          historico_ate: string | null
          historico_concluido_em: string | null
          id: number
          importar_desde: string
          imposto_percentual: number
          sincronizado_em: string | null
          sincronizando_desde: string | null
        }
        Insert: {
          atualizadas_ate?: string | null
          atualizado_em?: string
          avisar_desde?: string
          aviso_ativo?: boolean
          aviso_numeros?: string[]
          aviso_tolerancia?: number
          casos_erro?: string | null
          casos_lidos_ate?: string | null
          casos_resumo_diario?: boolean
          casos_sincronizado_em?: string | null
          custo_extra_venda?: number
          custo_flex?: number
          custos_erro?: string | null
          custos_lidos_em?: string | null
          erro?: string | null
          historico_ate?: string | null
          historico_concluido_em?: string | null
          id?: number
          importar_desde?: string
          imposto_percentual?: number
          sincronizado_em?: string | null
          sincronizando_desde?: string | null
        }
        Update: {
          atualizadas_ate?: string | null
          atualizado_em?: string
          avisar_desde?: string
          aviso_ativo?: boolean
          aviso_numeros?: string[]
          aviso_tolerancia?: number
          casos_erro?: string | null
          casos_lidos_ate?: string | null
          casos_resumo_diario?: boolean
          casos_sincronizado_em?: string | null
          custo_extra_venda?: number
          custo_flex?: number
          custos_erro?: string | null
          custos_lidos_em?: string | null
          erro?: string | null
          historico_ate?: string | null
          historico_concluido_em?: string | null
          id?: number
          importar_desde?: string
          imposto_percentual?: number
          sincronizado_em?: string | null
          sincronizando_desde?: string | null
        }
        Relationships: []
      }
      ml_venda_itens: {
        Row: {
          cancelado: boolean
          custo: number | null
          custo_extra: number
          custo_origem: string | null
          custo_unitario: number | null
          frete: number
          id: string
          imposto: number
          item_id: string | null
          linha: number
          olist_id: number | null
          outros: number
          pedido_id: number
          preco_unitario: number
          quantidade: number
          resultado: number | null
          sku: string | null
          tarifa: number
          tipo_anuncio: string | null
          titulo: string
          valor: number
          venda_id: number
        }
        Insert: {
          cancelado?: boolean
          custo?: number | null
          custo_extra?: number
          custo_origem?: string | null
          custo_unitario?: number | null
          frete?: number
          id?: string
          imposto?: number
          item_id?: string | null
          linha?: number
          olist_id?: number | null
          outros?: number
          pedido_id: number
          preco_unitario?: number
          quantidade: number
          resultado?: number | null
          sku?: string | null
          tarifa?: number
          tipo_anuncio?: string | null
          titulo: string
          valor?: number
          venda_id: number
        }
        Update: {
          cancelado?: boolean
          custo?: number | null
          custo_extra?: number
          custo_origem?: string | null
          custo_unitario?: number | null
          frete?: number
          id?: string
          imposto?: number
          item_id?: string | null
          linha?: number
          olist_id?: number | null
          outros?: number
          pedido_id?: number
          preco_unitario?: number
          quantidade?: number
          resultado?: number | null
          sku?: string | null
          tarifa?: number
          tipo_anuncio?: string | null
          titulo?: string
          valor?: number
          venda_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "ml_venda_itens_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "ml_vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      ml_vendas: {
        Row: {
          atualizada_ml_em: string | null
          aviso_em: string | null
          busca: string | null
          cobrancas: Json
          comprador: string | null
          criado_em: string
          custo_extra: number
          custo_produtos: number | null
          envio_id: number | null
          envio_status: string | null
          frete_comprador: number
          frete_descontado: boolean
          frete_loja: number
          frete_total: number
          id: number
          imposto: number
          itens_com_prejuizo: number
          itens_sem_custo: number
          liberacao_em: string | null
          liberado: boolean
          liquido: number
          liquido_ml: number
          logistica: string | null
          margem: number | null
          outros_ajustes: number
          pack_id: number | null
          pago_comprador: number
          pedidos: number[]
          reembolsado: number
          resultado: number | null
          revisar: string | null
          sincronizada_em: string
          situacao: string
          status: string
          tarifas: number
          unidades: number
          valor_produtos: number
          valores_finais: boolean
          vendida_em: string
        }
        Insert: {
          atualizada_ml_em?: string | null
          aviso_em?: string | null
          busca?: string | null
          cobrancas?: Json
          comprador?: string | null
          criado_em?: string
          custo_extra?: number
          custo_produtos?: number | null
          envio_id?: number | null
          envio_status?: string | null
          frete_comprador?: number
          frete_descontado?: boolean
          frete_loja?: number
          frete_total?: number
          id: number
          imposto?: number
          itens_com_prejuizo?: number
          itens_sem_custo?: number
          liberacao_em?: string | null
          liberado?: boolean
          liquido?: number
          liquido_ml?: number
          logistica?: string | null
          margem?: number | null
          outros_ajustes?: number
          pack_id?: number | null
          pago_comprador?: number
          pedidos: number[]
          reembolsado?: number
          resultado?: number | null
          revisar?: string | null
          sincronizada_em?: string
          situacao: string
          status: string
          tarifas?: number
          unidades?: number
          valor_produtos?: number
          valores_finais?: boolean
          vendida_em: string
        }
        Update: {
          atualizada_ml_em?: string | null
          aviso_em?: string | null
          busca?: string | null
          cobrancas?: Json
          comprador?: string | null
          criado_em?: string
          custo_extra?: number
          custo_produtos?: number | null
          envio_id?: number | null
          envio_status?: string | null
          frete_comprador?: number
          frete_descontado?: boolean
          frete_loja?: number
          frete_total?: number
          id?: number
          imposto?: number
          itens_com_prejuizo?: number
          itens_sem_custo?: number
          liberacao_em?: string | null
          liberado?: boolean
          liquido?: number
          liquido_ml?: number
          logistica?: string | null
          margem?: number | null
          outros_ajustes?: number
          pack_id?: number | null
          pago_comprador?: number
          pedidos?: number[]
          reembolsado?: number
          resultado?: number | null
          revisar?: string | null
          sincronizada_em?: string
          situacao?: string
          status?: string
          tarifas?: number
          unidades?: number
          valor_produtos?: number
          valores_finais?: boolean
          vendida_em?: string
        }
        Relationships: []
      }
      movimentos_estoque_olist: {
        Row: {
          criado_em: string
          enviado_em: string | null
          enviando_desde: string | null
          id: number
          id_lancamento: number | null
          lote: string | null
          motivo: string
          observacao: string | null
          olist_produto_id: number
          pedido_id: string | null
          pedido_item_id: string | null
          pedido_numero: number | null
          produto_id: string | null
          proximo_envio_em: string
          quantidade: number
          status: Database["public"]["Enums"]["status_movimento_olist"]
          tentativas: number
          tipo: string
          ultimo_erro: string | null
        }
        Insert: {
          criado_em?: string
          enviado_em?: string | null
          enviando_desde?: string | null
          id?: number
          id_lancamento?: number | null
          lote?: string | null
          motivo: string
          observacao?: string | null
          olist_produto_id: number
          pedido_id?: string | null
          pedido_item_id?: string | null
          pedido_numero?: number | null
          produto_id?: string | null
          proximo_envio_em?: string
          quantidade: number
          status?: Database["public"]["Enums"]["status_movimento_olist"]
          tentativas?: number
          tipo: string
          ultimo_erro?: string | null
        }
        Update: {
          criado_em?: string
          enviado_em?: string | null
          enviando_desde?: string | null
          id?: number
          id_lancamento?: number | null
          lote?: string | null
          motivo?: string
          observacao?: string | null
          olist_produto_id?: number
          pedido_id?: string | null
          pedido_item_id?: string | null
          pedido_numero?: number | null
          produto_id?: string | null
          proximo_envio_em?: string
          quantidade?: number
          status?: Database["public"]["Enums"]["status_movimento_olist"]
          tentativas?: number
          tipo?: string
          ultimo_erro?: string | null
        }
        Relationships: []
      }
      notas_vip_olist: {
        Row: {
          atualizado_em: string
          concluida_em: string | null
          criado_em: string
          erro: string | null
          erro_incerto: boolean
          iniciada_em: string | null
          olist_contato_id: number | null
          olist_nota_id: number | null
          olist_nota_numero: string | null
          olist_nota_serie: string | null
          olist_pedido_id: number | null
          olist_pedido_numero: number | null
          pedida_em: string
          pedida_por: string | null
          pedido_id: string
          pedidos_cancelados: number[]
          situacao: string
          total_enviado: number | null
        }
        Insert: {
          atualizado_em?: string
          concluida_em?: string | null
          criado_em?: string
          erro?: string | null
          erro_incerto?: boolean
          iniciada_em?: string | null
          olist_contato_id?: number | null
          olist_nota_id?: number | null
          olist_nota_numero?: string | null
          olist_nota_serie?: string | null
          olist_pedido_id?: number | null
          olist_pedido_numero?: number | null
          pedida_em?: string
          pedida_por?: string | null
          pedido_id: string
          pedidos_cancelados?: number[]
          situacao: string
          total_enviado?: number | null
        }
        Update: {
          atualizado_em?: string
          concluida_em?: string | null
          criado_em?: string
          erro?: string | null
          erro_incerto?: boolean
          iniciada_em?: string | null
          olist_contato_id?: number | null
          olist_nota_id?: number | null
          olist_nota_numero?: string | null
          olist_nota_serie?: string | null
          olist_pedido_id?: number | null
          olist_pedido_numero?: number | null
          pedida_em?: string
          pedida_por?: string | null
          pedido_id?: string
          pedidos_cancelados?: number[]
          situacao?: string
          total_enviado?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "notas_vip_olist_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notas_vip_olist_pedida_por_fkey"
            columns: ["pedida_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      notificacoes: {
        Row: {
          atendimento_id: string | null
          autor_id: string | null
          campanha_id: string | null
          criado_em: string
          id: string
          lida_em: string | null
          email_campanha_id: string | null
          lote_cerveja_id: string | null
          pedido_id: string | null
          perfil_id: string
          quantidade: number
          tarefa_id: string | null
          texto: string | null
          tipo: string
          titulo: string
        }
        Insert: {
          atendimento_id?: string | null
          autor_id?: string | null
          campanha_id?: string | null
          criado_em?: string
          id?: string
          lida_em?: string | null
          email_campanha_id?: string | null
          lote_cerveja_id?: string | null
          pedido_id?: string | null
          perfil_id: string
          quantidade?: number
          tarefa_id?: string | null
          texto?: string | null
          tipo: string
          titulo: string
        }
        Update: {
          atendimento_id?: string | null
          autor_id?: string | null
          campanha_id?: string | null
          criado_em?: string
          id?: string
          lida_em?: string | null
          email_campanha_id?: string | null
          lote_cerveja_id?: string | null
          pedido_id?: string | null
          perfil_id?: string
          quantidade?: number
          tarefa_id?: string | null
          texto?: string | null
          tipo?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "notificacoes_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "vw_campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_lote_cerveja_id_fkey"
            columns: ["lote_cerveja_id"]
            isOneToOne: false
            referencedRelation: "lotes_cervejas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_perfil_id_fkey"
            columns: ["perfil_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacoes_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_tarefas"
            referencedColumns: ["id"]
          },
        ]
      }
      olist_custos: {
        Row: {
          componentes: Json | null
          componentes_lidos_em: string | null
          custo_medio: number
          lido_em: string
          nome: string
          olist_id: number
          preco_custo: number
          situacao: string | null
          sku: string | null
          tipo: string | null
        }
        Insert: {
          componentes?: Json | null
          componentes_lidos_em?: string | null
          custo_medio?: number
          lido_em?: string
          nome: string
          olist_id: number
          preco_custo?: number
          situacao?: string | null
          sku?: string | null
          tipo?: string | null
        }
        Update: {
          componentes?: Json | null
          componentes_lidos_em?: string | null
          custo_medio?: number
          lido_em?: string
          nome?: string
          olist_id?: number
          preco_custo?: number
          situacao?: string | null
          sku?: string | null
          tipo?: string | null
        }
        Relationships: []
      }
      pedido_itens: {
        Row: {
          descricao: string
          estoque_olist_devolvido: number
          id: string
          pedido_id: string
          pre_venda_id: string | null
          pre_venda_titulo: string | null
          preco_unitario: number
          produto_id: string | null
          quantidade: number
          total: number
        }
        Insert: {
          descricao: string
          estoque_olist_devolvido?: number
          id?: string
          pedido_id: string
          pre_venda_id?: string | null
          pre_venda_titulo?: string | null
          preco_unitario: number
          produto_id?: string | null
          quantidade: number
          total?: number
        }
        Update: {
          descricao?: string
          estoque_olist_devolvido?: number
          id?: string
          pedido_id?: string
          pre_venda_id?: string | null
          pre_venda_titulo?: string | null
          preco_unitario?: number
          produto_id?: string | null
          quantidade?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "pedido_itens_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_itens_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "vw_pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedido_itens_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos: {
        Row: {
          atualizado_em: string
          caixa: Database["public"]["Enums"]["situacao_caixa"] | null
          caixa_fechada_em: string | null
          canal: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas: number
          criado_em: string
          criado_por: string | null
          desconto: number
          endereco_entrega: Json | null
          forma_pagamento: string | null
          frete: Database["public"]["Enums"]["situacao_frete"] | null
          frete_cotacao: Json | null
          id: string
          numero: number
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"]
          pago_fora_pix: number
          pago_em: string | null
          pre_venda_id: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"]
          status_pagamento: Database["public"]["Enums"]["status_pagamento"]
          subtotal: number
          taxa_entrega: number
          total: number
          ultima_cobranca_em: string | null
        }
        Insert: {
          atualizado_em?: string
          caixa?: Database["public"]["Enums"]["situacao_caixa"] | null
          caixa_fechada_em?: string | null
          canal?: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas?: number
          criado_em?: string
          criado_por?: string | null
          desconto?: number
          endereco_entrega?: Json | null
          forma_pagamento?: string | null
          frete?: Database["public"]["Enums"]["situacao_frete"] | null
          frete_cotacao?: Json | null
          id?: string
          numero?: never
          observacoes?: string | null
          origem?: Database["public"]["Enums"]["origem_pedido"]
          pago_fora_pix?: number
          pago_em?: string | null
          pre_venda_id?: string | null
          shopify_order_id?: string | null
          status?: Database["public"]["Enums"]["status_pedido"]
          status_pagamento?: Database["public"]["Enums"]["status_pagamento"]
          subtotal?: number
          taxa_entrega?: number
          total?: number
          ultima_cobranca_em?: string | null
        }
        Update: {
          atualizado_em?: string
          caixa?: Database["public"]["Enums"]["situacao_caixa"] | null
          caixa_fechada_em?: string | null
          canal?: Database["public"]["Enums"]["canal_venda"]
          cliente_id?: string
          cobrancas_enviadas?: number
          criado_em?: string
          criado_por?: string | null
          desconto?: number
          endereco_entrega?: Json | null
          forma_pagamento?: string | null
          frete?: Database["public"]["Enums"]["situacao_frete"] | null
          frete_cotacao?: Json | null
          id?: string
          numero?: never
          observacoes?: string | null
          origem?: Database["public"]["Enums"]["origem_pedido"]
          pago_fora_pix?: number
          pago_em?: string | null
          pre_venda_id?: string | null
          shopify_order_id?: string | null
          status?: Database["public"]["Enums"]["status_pedido"]
          status_pagamento?: Database["public"]["Enums"]["status_pagamento"]
          subtotal?: number
          taxa_entrega?: number
          total?: number
          ultima_cobranca_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "vw_pre_vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos_erp: {
        Row: {
          canal: string
          data_pedido: string
          ecommerce: string | null
          id: number
          itens_lidos_em: string | null
          numero: number | null
          numero_ecommerce: string | null
          sincronizado_em: string
          situacao: number
          valor: number
        }
        Insert: {
          canal: string
          data_pedido: string
          ecommerce?: string | null
          id: number
          itens_lidos_em?: string | null
          numero?: number | null
          numero_ecommerce?: string | null
          sincronizado_em?: string
          situacao?: number
          valor?: number
        }
        Update: {
          canal?: string
          data_pedido?: string
          ecommerce?: string | null
          id?: number
          itens_lidos_em?: string | null
          numero?: number | null
          numero_ecommerce?: string | null
          sincronizado_em?: string
          situacao?: number
          valor?: number
        }
        Relationships: []
      }
      pedidos_erp_itens: {
        Row: {
          criado_em: string
          id: number
          kit_nome: string | null
          kit_olist_id: number | null
          kit_sku: string | null
          movimento_id: number | null
          olist_produto_id: number
          pedido_id: number
          quantidade: number
          sku: string | null
        }
        Insert: {
          criado_em?: string
          id?: never
          kit_nome?: string | null
          kit_olist_id?: number | null
          kit_sku?: string | null
          movimento_id?: number | null
          olist_produto_id: number
          pedido_id: number
          quantidade: number
          sku?: string | null
        }
        Update: {
          criado_em?: string
          id?: never
          kit_nome?: string | null
          kit_olist_id?: number | null
          kit_sku?: string | null
          movimento_id?: number | null
          olist_produto_id?: number
          pedido_id?: number
          quantidade?: number
          sku?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_erp_itens_movimento_id_fkey"
            columns: ["movimento_id"]
            isOneToOne: false
            referencedRelation: "lote_movimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_erp_itens_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos_erp"
            referencedColumns: ["id"]
          },
        ]
      }
      perfis: {
        Row: {
          ativo: boolean
          atualizado_em: string
          cargo: string | null
          criado_em: string
          email: string | null
          foto_url: string | null
          id: string
          nome: string
          papel: Database["public"]["Enums"]["papel_usuario"]
          participa_tarefas: boolean
          trocar_senha: boolean
          whatsapp: string | null
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          email?: string | null
          foto_url?: string | null
          id: string
          nome?: string
          papel?: Database["public"]["Enums"]["papel_usuario"]
          participa_tarefas?: boolean
          trocar_senha?: boolean
          whatsapp?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          email?: string | null
          foto_url?: string | null
          id?: string
          nome?: string
          papel?: Database["public"]["Enums"]["papel_usuario"]
          participa_tarefas?: boolean
          trocar_senha?: boolean
          whatsapp?: string | null
        }
        Relationships: []
      }
      pre_venda_itens: {
        Row: {
          id: string
          limite_por_cliente: number | null
          ordem: number
          pre_venda_id: string
          preco: number
          produto_id: string
          quantidade_disponivel: number | null
        }
        Insert: {
          id?: string
          limite_por_cliente?: number | null
          ordem?: number
          pre_venda_id: string
          preco: number
          produto_id: string
          quantidade_disponivel?: number | null
        }
        Update: {
          id?: string
          limite_por_cliente?: number | null
          ordem?: number
          pre_venda_id?: string
          preco?: number
          produto_id?: string
          quantidade_disponivel?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pre_venda_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_venda_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "vw_pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_venda_itens_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      pre_vendas: {
        Row: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          criado_em: string
          criado_por: string | null
          descricao: string | null
          encerra_em: string | null
          estoque_olist_devolvido_em: string | null
          estoque_olist_devolvido_por: string | null
          id: string
          previsao_entrega: string | null
          slug: string
          status: Database["public"]["Enums"]["status_pre_venda"]
          taxa_entrega: number
          titulo: string
        }
        Insert: {
          atualizado_em?: string
          canal?: Database["public"]["Enums"]["canal_venda"]
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          encerra_em?: string | null
          estoque_olist_devolvido_em?: string | null
          estoque_olist_devolvido_por?: string | null
          id?: string
          previsao_entrega?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["status_pre_venda"]
          taxa_entrega?: number
          titulo: string
        }
        Update: {
          atualizado_em?: string
          canal?: Database["public"]["Enums"]["canal_venda"]
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          encerra_em?: string | null
          estoque_olist_devolvido_em?: string | null
          estoque_olist_devolvido_por?: string | null
          id?: string
          previsao_entrega?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["status_pre_venda"]
          taxa_entrega?: number
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "pre_vendas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      shopify_colecoes: {
        Row: {
          ativa: boolean
          handle: string | null
          id: string
          lida_em: string
          produtos: number
          tipo: Database["public"]["Enums"]["tipo_colecao"]
          tipo_manual: boolean
          titulo: string
        }
        Insert: {
          ativa?: boolean
          handle?: string | null
          id: string
          lida_em?: string
          produtos?: number
          tipo?: Database["public"]["Enums"]["tipo_colecao"]
          tipo_manual?: boolean
          titulo: string
        }
        Update: {
          ativa?: boolean
          handle?: string | null
          id?: string
          lida_em?: string
          produtos?: number
          tipo?: Database["public"]["Enums"]["tipo_colecao"]
          tipo_manual?: boolean
          titulo?: string
        }
        Relationships: []
      }
      shopify_compra_itens: {
        Row: {
          compra_id: string
          linha: number
          produto_id: string | null
          quantidade: number
          titulo: string
        }
        Insert: {
          compra_id: string
          linha: number
          produto_id?: string | null
          quantidade: number
          titulo: string
        }
        Update: {
          compra_id?: string
          linha?: number
          produto_id?: string | null
          quantidade?: number
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopify_compra_itens_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "shopify_compras"
            referencedColumns: ["id"]
          },
        ]
      }
      shopify_compras: {
        Row: {
          atualizado_em: string
          cancelado: boolean
          cliente_id: string | null
          comprado_em: string
          id: string
          lida_em: string
          numero: string | null
          status_financeiro: string | null
          teste: boolean
          valida: boolean
          valor: number
        }
        Insert: {
          atualizado_em: string
          cancelado?: boolean
          cliente_id?: string | null
          comprado_em: string
          id: string
          lida_em?: string
          numero?: string | null
          status_financeiro?: string | null
          teste?: boolean
          valor?: number
        }
        Update: {
          atualizado_em?: string
          cancelado?: boolean
          cliente_id?: string | null
          comprado_em?: string
          id?: string
          lida_em?: string
          numero?: string | null
          status_financeiro?: string | null
          teste?: boolean
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "shopify_compras_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopify_compras_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      shopify_produtos: {
        Row: {
          colecao_ids: string[]
          id: string
          lido_em: string
          marca: string | null
          titulo: string
        }
        Insert: {
          colecao_ids?: string[]
          id: string
          lido_em?: string
          marca?: string | null
          titulo: string
        }
        Update: {
          colecao_ids?: string[]
          id?: string
          lido_em?: string
          marca?: string | null
          titulo?: string
        }
        Relationships: []
      }
      produtos: {
        Row: {
          ativo: boolean
          atualizado_em: string
          cervejaria: string | null
          cervejas_do_kit: Json
          criado_em: string
          descricao: string | null
          estilo: string | null
          fornecedor_id: string | null
          fotos: string[]
          id: string
          imagem_url: string | null
          nome: string
          preco: number
          shopify_product_id: string | null
          shopify_variant_id: string | null
          sku: string | null
          teor_alcoolico: number | null
          volume_ml: number | null
          olist_id: number | null
          olist_kit: Json
          olist_vip_id: number | null
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          cervejaria?: string | null
          cervejas_do_kit?: Json
          criado_em?: string
          descricao?: string | null
          estilo?: string | null
          fornecedor_id?: string | null
          fotos?: string[]
          id?: string
          imagem_url?: string | null
          nome: string
          preco?: number
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          sku?: string | null
          teor_alcoolico?: number | null
          volume_ml?: number | null
          olist_id?: number | null
          olist_kit?: Json
          olist_vip_id?: number | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          cervejaria?: string | null
          cervejas_do_kit?: Json
          criado_em?: string
          descricao?: string | null
          estilo?: string | null
          fornecedor_id?: string | null
          fotos?: string[]
          id?: string
          imagem_url?: string | null
          nome?: string
          preco?: number
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          sku?: string | null
          teor_alcoolico?: number | null
          volume_ml?: number | null
          olist_id?: number | null
          olist_kit?: Json
          olist_vip_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "produtos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa_anexos: {
        Row: {
          altura: number | null
          criado_em: string
          enviado_por: string | null
          id: string
          largura: number | null
          mime: string
          nome: string
          path: string
          tamanho: number
          tarefa_id: string
        }
        Insert: {
          altura?: number | null
          criado_em?: string
          enviado_por?: string | null
          id?: string
          largura?: number | null
          mime: string
          nome: string
          path: string
          tamanho: number
          tarefa_id: string
        }
        Update: {
          altura?: number | null
          criado_em?: string
          enviado_por?: string | null
          id?: string
          largura?: number | null
          mime?: string
          nome?: string
          path?: string
          tamanho?: number
          tarefa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_anexos_enviado_por_fkey"
            columns: ["enviado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_anexos_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_anexos_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_tarefas"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa_eventos: {
        Row: {
          autor_id: string | null
          criado_em: string
          dados: Json
          id: string
          tarefa_id: string
          texto: string | null
          tipo: string
        }
        Insert: {
          autor_id?: string | null
          criado_em?: string
          dados?: Json
          id?: string
          tarefa_id: string
          texto?: string | null
          tipo: string
        }
        Update: {
          autor_id?: string | null
          criado_em?: string
          dados?: Json
          id?: string
          tarefa_id?: string
          texto?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_eventos_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_eventos_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_eventos_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_tarefas"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa_responsaveis: {
        Row: {
          adicionado_por: string | null
          criado_em: string
          perfil_id: string
          tarefa_id: string
        }
        Insert: {
          adicionado_por?: string | null
          criado_em?: string
          perfil_id: string
          tarefa_id: string
        }
        Update: {
          adicionado_por?: string | null
          criado_em?: string
          perfil_id?: string
          tarefa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_responsaveis_adicionado_por_fkey"
            columns: ["adicionado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_responsaveis_perfil_id_fkey"
            columns: ["perfil_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_responsaveis_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_responsaveis_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_tarefas"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefas: {
        Row: {
          atualizado_em: string
          concluida_em: string | null
          criado_em: string
          criado_por: string | null
          descricao: string | null
          id: string
          impedida_em: string | null
          impedida_por: string | null
          impedimento: string | null
          numero: number
          prazo: string | null
          prioridade: Database["public"]["Enums"]["prioridade_tarefa"]
          status: Database["public"]["Enums"]["status_tarefa"]
          titulo: string
        }
        Insert: {
          atualizado_em?: string
          concluida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          id?: string
          impedida_em?: string | null
          impedida_por?: string | null
          impedimento?: string | null
          numero?: never
          prazo?: string | null
          prioridade?: Database["public"]["Enums"]["prioridade_tarefa"]
          status?: Database["public"]["Enums"]["status_tarefa"]
          titulo: string
        }
        Update: {
          atualizado_em?: string
          concluida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          id?: string
          impedida_em?: string | null
          impedida_por?: string | null
          impedimento?: string | null
          numero?: never
          prazo?: string | null
          prioridade?: Database["public"]["Enums"]["prioridade_tarefa"]
          status?: Database["public"]["Enums"]["status_tarefa"]
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefas_impedida_por_fkey"
            columns: ["impedida_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      vendedores: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          email: string | null
          id: string
          nome: string
          observacoes: string | null
          whatsapp: string | null
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          email?: string | null
          id?: string
          nome: string
          observacoes?: string | null
          whatsapp?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          email?: string | null
          id?: string
          nome?: string
          observacoes?: string | null
          whatsapp?: string | null
        }
        Relationships: []
      }
      webhooks: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          eventos: string[]
          id: string
          nome: string
          segredo: string
          url: string
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          eventos?: string[]
          id?: string
          nome: string
          segredo?: string
          url: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          eventos?: string[]
          id?: string
          nome?: string
          segredo?: string
          url?: string
        }
        Relationships: []
      }
      whatsapp_contatos: {
        Row: {
          anotacoes: string | null
          atualizado_em: string
          chatid: string
          criado_em: string
          foto_conferida_em: string | null
          foto_expira_em: string | null
          foto_url: string | null
          id: string
          lead_id: string | null
          nome: string | null
          nome_whatsapp: string | null
          whatsapp: string | null
        }
        Insert: {
          anotacoes?: string | null
          atualizado_em?: string
          chatid: string
          criado_em?: string
          foto_conferida_em?: string | null
          foto_expira_em?: string | null
          foto_url?: string | null
          id?: string
          lead_id?: string | null
          nome?: string | null
          nome_whatsapp?: string | null
          whatsapp?: string | null
        }
        Update: {
          anotacoes?: string | null
          atualizado_em?: string
          chatid?: string
          criado_em?: string
          foto_conferida_em?: string | null
          foto_expira_em?: string | null
          foto_url?: string | null
          id?: string
          lead_id?: string | null
          nome?: string | null
          nome_whatsapp?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "vw_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_descadastros: {
        Row: {
          campanha_id: string | null
          criado_em: string
          origem: string
          whatsapp: string
        }
        Insert: {
          campanha_id?: string | null
          criado_em?: string
          origem: string
          whatsapp: string
        }
        Update: {
          campanha_id?: string | null
          criado_em?: string
          origem?: string
          whatsapp?: string
        }
        Relationships: []
      }
      whatsapp_mensagens: {
        Row: {
          atendimento_id: string | null
          citada_wa_id: string | null
          contato_id: string
          criado_em: string
          direcao: Database["public"]["Enums"]["direcao_mensagem"]
          enviada_em: string
          enviada_por: string | null
          erro: string | null
          id: string
          midia_mime: string | null
          midia_nome: string | null
          midia_path: string | null
          midia_segundos: number | null
          midia_status: string | null
          status: Database["public"]["Enums"]["status_mensagem_whatsapp"] | null
          texto: string | null
          tipo: string
          wa_id: string | null
          wa_messageid: string | null
        }
        Insert: {
          atendimento_id?: string | null
          citada_wa_id?: string | null
          contato_id: string
          criado_em?: string
          direcao: Database["public"]["Enums"]["direcao_mensagem"]
          enviada_em?: string
          enviada_por?: string | null
          erro?: string | null
          id?: string
          midia_mime?: string | null
          midia_nome?: string | null
          midia_path?: string | null
          midia_segundos?: number | null
          midia_status?: string | null
          status?:
            | Database["public"]["Enums"]["status_mensagem_whatsapp"]
            | null
          texto?: string | null
          tipo?: string
          wa_id?: string | null
          wa_messageid?: string | null
        }
        Update: {
          atendimento_id?: string | null
          citada_wa_id?: string | null
          contato_id?: string
          criado_em?: string
          direcao?: Database["public"]["Enums"]["direcao_mensagem"]
          enviada_em?: string
          enviada_por?: string | null
          erro?: string | null
          id?: string
          midia_mime?: string | null
          midia_nome?: string | null
          midia_path?: string | null
          midia_segundos?: number | null
          midia_status?: string | null
          status?:
            | Database["public"]["Enums"]["status_mensagem_whatsapp"]
            | null
          texto?: string | null
          tipo?: string
          wa_id?: string | null
          wa_messageid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_mensagens_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_mensagens_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_mensagens_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_mensagens_enviada_por_fkey"
            columns: ["enviada_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_oficial: {
        Row: {
          app_id: string | null
          atualizado_em: string
          conectado_em: string | null
          conectado_por: string | null
          custos_conferidos_em: string | null
          id: number
          limite_tier: string | null
          nome_verificado: string | null
          numero: string | null
          phone_number_id: string | null
          preco_marketing: number | null
          preco_marketing_dia: string | null
          preco_moeda: string | null
          qualidade: string | null
          rotina_desde: string | null
          status_nome: string | null
          token_verificacao: string
          ultimo_erro: string | null
          verificado_em: string | null
          waba_id: string | null
          webhook_recebido_em: string | null
        }
        Insert: {
          app_id?: string | null
          atualizado_em?: string
          conectado_em?: string | null
          conectado_por?: string | null
          custos_conferidos_em?: string | null
          id?: number
          limite_tier?: string | null
          nome_verificado?: string | null
          numero?: string | null
          phone_number_id?: string | null
          preco_marketing?: number | null
          preco_marketing_dia?: string | null
          preco_moeda?: string | null
          qualidade?: string | null
          rotina_desde?: string | null
          status_nome?: string | null
          token_verificacao?: string
          ultimo_erro?: string | null
          verificado_em?: string | null
          waba_id?: string | null
          webhook_recebido_em?: string | null
        }
        Update: {
          app_id?: string | null
          atualizado_em?: string
          conectado_em?: string | null
          conectado_por?: string | null
          custos_conferidos_em?: string | null
          id?: number
          limite_tier?: string | null
          nome_verificado?: string | null
          numero?: string | null
          phone_number_id?: string | null
          preco_marketing?: number | null
          preco_marketing_dia?: string | null
          preco_moeda?: string | null
          qualidade?: string | null
          rotina_desde?: string | null
          status_nome?: string | null
          token_verificacao?: string
          ultimo_erro?: string | null
          verificado_em?: string | null
          waba_id?: string | null
          webhook_recebido_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_oficial_conectado_por_fkey"
            columns: ["conectado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      vw_email_campanhas: {
        Row: {
          aberturas: number | null
          agendada_para: string | null
          assunto: string | null
          bounces: number | null
          cliques: number | null
          criado_em: string | null
          criado_por: string | null
          descadastros: number | null
          entregues: number | null
          enviada_em: string | null
          erro: string | null
          id: string | null
          iniciada_em: string | null
          modo_teste: boolean | null
          nome: string | null
          origem: Database["public"]["Enums"]["email_origem"] | null
          publico_descricao: string | null
          rotina_id: string | null
          spam: number | null
          status: Database["public"]["Enums"]["email_campanha_status"] | null
          template_id: string | null
          total_destinatarios: number | null
        }
        Relationships: []
      }
      vw_email_rotinas: {
        Row: {
          aberturas: number | null
          agenda_dias: number[] | null
          agenda_hora: string | null
          assunto: string | null
          ativa: boolean | null
          ativada_em: string | null
          ativada_por: string | null
          atraso_minutos: number | null
          atualizado_em: string | null
          cliques: number | null
          condicoes: Json | null
          criado_em: string | null
          criado_por: string | null
          enviados: number | null
          falhas: number | null
          gatilho: Database["public"]["Enums"]["email_gatilho"] | null
          html_congelado: string | null
          id: string | null
          janela_fim: string | null
          janela_inicio: string | null
          nome: string | null
          pendentes: number | null
          preview_texto: string | null
          pulados: number | null
          template_id: string | null
          ultima_execucao_em: string | null
          ultima_varredura_em: string | null
        }
        Relationships: []
      }
      vw_itens_comprados_loja: {
        Row: {
          cliente_id: string | null
          colecao_ids: string[] | null
          comprado_em: string | null
          compra_id: string | null
          produto_id: string | null
          quantidade: number | null
          titulo: string | null
        }
        Relationships: []
      }
      vw_atendimentos: {
        Row: {
          atualizado_em: string | null
          busca: string | null
          chatid: string | null
          cliente_id: string | null
          cliente_nome: string | null
          contato_foto: string | null
          contato_id: string | null
          contato_nome: string | null
          criado_em: string | null
          etiquetas: Json | null
          id: string | null
          lead_id: string | null
          nao_lidas: number | null
          nome_whatsapp: string | null
          numero: number | null
          primeira_resposta_em: string | null
          resolvido_em: string | null
          responsavel_id: string | null
          responsavel_nome: string | null
          status: Database["public"]["Enums"]["status_atendimento"] | null
          ultima_mensagem_direcao:
            | Database["public"]["Enums"]["direcao_mensagem"]
            | null
          ultima_mensagem_em: string | null
          ultima_mensagem_previa: string | null
          whatsapp: string | null
        }
        Relationships: [
          {
            foreignKeyName: "atendimentos_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimentos_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "vw_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_campanhas: {
        Row: {
          aprovada_em: string | null
          agendada_para: string | null
          decidir_envio: boolean | null
          horario_envio: string | null
          aguardar_ate: string | null
          atualizado_em: string | null
          botao_sair: boolean | null
          botao_texto: string | null
          botao_url: string | null
          concluida_em: string | null
          criado_em: string | null
          criado_por: string | null
          custo_meta: number | null
          custo_meta_em: string | null
          entregues: number | null
          enviadas: number | null
          falhas: number | null
          id: string | null
          ignoradas: number | null
          imagem_path: string | null
          iniciada_em: string | null
          lidas: number | null
          lista_id: string | null
          modelo_assinatura: string | null
          modelo_categoria: string | null
          modelo_id: string | null
          modelo_motivo: string | null
          modelo_nome: string | null
          modelo_status: string | null
          nome: string | null
          nome_padrao: string | null
          origem: string | null
          origem_descricao: string | null
          pausada_motivo: string | null
          pendentes: number | null
          processando_desde: string | null
          respostas: number | null
          contatos_lidos: number | null
          repetidos: number | null
          rodape: string | null
          sairam: number | null
          status: Database["public"]["Enums"]["status_campanha"] | null
          texto: string | null
          total: number | null
          ultimo_erro: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campanhas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanhas_lista_id_fkey"
            columns: ["lista_id"]
            isOneToOne: false
            referencedRelation: "leads_listas"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_clientes: {
        Row: {
          app_usuario_id: string | null
          atualizado_em: string | null
          bairro: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          cpf: string | null
          criado_em: string | null
          data_nascimento: string | null
          em_aberto: number | null
          email: string | null
          id: string | null
          logradouro: string | null
          nome: string | null
          numero: string | null
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_cliente"] | null
          pedidos: number | null
          referencia: string | null
          shopify_customer_id: string | null
          tags: string[] | null
          total_gasto: number | null
          uf: string | null
          ultimo_pedido_em: string | null
          vip: boolean | null
          whatsapp: string | null
        }
        Relationships: []
      }
      vw_contas_pagar: {
        Row: {
          atualizado_em: string | null
          categoria: string | null
          competencia: string | null
          conta_fixa_id: string | null
          criado_em: string | null
          descricao: string | null
          forma_pagamento: string | null
          fornecedor_id: string | null
          fornecedor_nome: string | null
          id: string | null
          observacoes: string | null
          pago_em: string | null
          projeto: string | null
          situacao: string | null
          status: Database["public"]["Enums"]["status_conta"] | null
          tipo: Database["public"]["Enums"]["tipo_conta"] | null
          valor: number | null
          valor_pago: number | null
          vencimento: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contas_pagar_conta_fixa_id_fkey"
            columns: ["conta_fixa_id"]
            isOneToOne: false
            referencedRelation: "contas_fixas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_pagar_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_contas_receber: {
        Row: {
          atualizado_em: string | null
          categoria: string | null
          competencia: string | null
          criado_em: string | null
          descricao: string | null
          forma_pagamento: string | null
          id: string | null
          observacoes: string | null
          pagador: string | null
          recebido_em: string | null
          situacao: string | null
          status: Database["public"]["Enums"]["status_recebimento"] | null
          valor: number | null
          valor_recebido: number | null
          vencimento: string | null
        }
        Insert: {
          atualizado_em?: string | null
          categoria?: string | null
          competencia?: string | null
          criado_em?: string | null
          descricao?: string | null
          forma_pagamento?: string | null
          id?: string | null
          observacoes?: string | null
          pagador?: string | null
          recebido_em?: string | null
          situacao?: never
          status?: Database["public"]["Enums"]["status_recebimento"] | null
          valor?: number | null
          valor_recebido?: number | null
          vencimento?: string | null
        }
        Update: {
          atualizado_em?: string | null
          categoria?: string | null
          competencia?: string | null
          criado_em?: string | null
          descricao?: string | null
          forma_pagamento?: string | null
          id?: string | null
          observacoes?: string | null
          pagador?: string | null
          recebido_em?: string | null
          situacao?: never
          status?: Database["public"]["Enums"]["status_recebimento"] | null
          valor?: number | null
          valor_recebido?: number | null
          vencimento?: string | null
        }
        Relationships: []
      }
      vw_leads: {
        Row: {
          busca: string | null
          criado_em: string | null
          dados: Json | null
          ddd: string | null
          email: string | null
          id: string | null
          ja_cliente: boolean | null
          linha: number | null
          lista_id: string | null
          nome: string | null
          whatsapp: string | null
        }
        Insert: {
          busca?: string | null
          criado_em?: string | null
          dados?: Json | null
          ddd?: string | null
          email?: string | null
          id?: string | null
          ja_cliente?: never
          linha?: number | null
          lista_id?: string | null
          nome?: string | null
          whatsapp?: string | null
        }
        Update: {
          busca?: string | null
          criado_em?: string | null
          dados?: Json | null
          ddd?: string | null
          email?: string | null
          id?: string | null
          ja_cliente?: never
          linha?: number | null
          lista_id?: string | null
          nome?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_lista_id_fkey"
            columns: ["lista_id"]
            isOneToOne: false
            referencedRelation: "leads_listas"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_leads_pastas: {
        Row: {
          atualizado_em: string | null
          com_email: number | null
          com_whatsapp: number | null
          contagem_pendente: boolean | null
          criado_em: string | null
          criado_por: string | null
          ddds: Json | null
          descricao: string | null
          id: string | null
          leads: number | null
          listas: number | null
          nome: string | null
          sem_whatsapp_com_email: number | null
          ultima_lista_em: string | null
          whatsapp_unicos: number | null
          whatsapp_validos: number | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_pastas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_pedidos: {
        Row: {
          atualizado_em: string | null
          canal: Database["public"]["Enums"]["canal_venda"] | null
          cliente_id: string | null
          cliente_nome: string | null
          cliente_whatsapp: string | null
          cobrancas_enviadas: number | null
          criado_em: string | null
          criado_por: string | null
          desconto: number | null
          endereco_entrega: Json | null
          forma_pagamento: string | null
          id: string | null
          numero: number | null
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"] | null
          pago_em: string | null
          pre_venda_id: string | null
          pre_venda_titulo: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"] | null
          status_pagamento:
            | Database["public"]["Enums"]["status_pagamento"]
            | null
          subtotal: number | null
          taxa_entrega: number | null
          total: number | null
          ultima_cobranca_em: string | null
          unidades: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_atendimentos"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "vw_clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "vw_pre_vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_pre_venda_itens: {
        Row: {
          cervejaria: string | null
          cervejas_do_kit: Json | null
          descricao: string | null
          estilo: string | null
          fotos: string[] | null
          id: string | null
          imagem_url: string | null
          limite_por_cliente: number | null
          nome: string | null
          ordem: number | null
          pre_venda_id: string | null
          preco: number | null
          produto_id: string | null
          quantidade_disponivel: number | null
          restante: number | null
          teor_alcoolico: number | null
          vendido: number | null
          volume_ml: number | null
          estoque_olist: number | null
          olist_id: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pre_venda_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_venda_itens_pre_venda_id_fkey"
            columns: ["pre_venda_id"]
            isOneToOne: false
            referencedRelation: "vw_pre_vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_venda_itens_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_pre_vendas: {
        Row: {
          atualizado_em: string | null
          canal: Database["public"]["Enums"]["canal_venda"] | null
          criado_em: string | null
          criado_por: string | null
          descricao: string | null
          encerra_em: string | null
          id: string | null
          pedidos: number | null
          previsao_entrega: string | null
          slug: string | null
          status: Database["public"]["Enums"]["status_pre_venda"] | null
          status_efetivo: Database["public"]["Enums"]["status_pre_venda"] | null
          taxa_entrega: number | null
          titulo: string | null
          total_recebido: number | null
          total_vendido: number | null
          unidades: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pre_vendas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_influenciador_prospectos: {
        Row: {
          atualizado_em: string | null
          audiencia: string | null
          contatos: number | null
          criado_em: string | null
          criado_por: string | null
          email: string | null
          etapa: Database["public"]["Enums"]["etapa_prospeccao"] | null
          id: string | null
          influenciador_cupom: string | null
          influenciador_id: string | null
          influenciador_nome: string | null
          instagram: string | null
          lista: string | null
          nicho: string | null
          nome: string | null
          observacoes: string | null
          potencial: string | null
          prioridade: number | null
          responsavel_id: string | null
          responsavel_nome: string | null
          retornar_em: string | null
          retorno_pendente: boolean | null
          seguidores: number | null
          ultima_nota: string | null
          ultima_resposta: string | null
          ultimo_autor_id: string | null
          ultimo_autor_nome: string | null
          ultimo_canal: string | null
          ultimo_contato_em: string | null
          whatsapp: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_prospectos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_prospectos_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_influenciador_vendas: {
        Row: {
          alerta: string | null
          atualizado_em: string | null
          base: number | null
          bloqueada: boolean | null
          comissao: number | null
          criado_em: string | null
          cupom: string | null
          desconto: number | null
          dia: string | null
          frete: number | null
          id: string | null
          influenciador_id: string | null
          influenciador_nome: string | null
          liberar_em: string | null
          origem: string | null
          pagamento_id: string | null
          pedido_cancelado: boolean | null
          pedido_em: string | null
          pedido_id: string | null
          pedido_numero: string | null
          percentual: number | null
          shopify_order_id: string | null
          situacao: string | null
          status: Database["public"]["Enums"]["status_comissao"] | null
          status_financeiro: string | null
          valor_pedido: number | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciador_vendas_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "vw_influenciadores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pagamento_id_fkey"
            columns: ["pagamento_id"]
            isOneToOne: false
            referencedRelation: "influenciador_pagamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "influenciador_vendas_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "vw_pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_influenciadores: {
        Row: {
          acesso_criado_em: string | null
          alertas: number | null
          atualizado_em: string | null
          chave_pix: string | null
          comissao_percentual: number | null
          comissao_total: number | null
          contar_desde: string | null
          criado_em: string | null
          criado_por: string | null
          cupom: string | null
          cupom_conferido_em: string | null
          cupom_detalhe: string | null
          cupom_situacao: string | null
          desconto_percentual: number | null
          documento: string | null
          email: string | null
          id: string | null
          instagram: string | null
          nome: string | null
          nome_recebedor: string | null
          observacoes: string | null
          pedidos: number | null
          recebido: number | null
          saldo_a_liberar: number | null
          saldo_aguardando: number | null
          saldo_disponivel: number | null
          shopify_desconto_id: string | null
          status: Database["public"]["Enums"]["status_influenciador"] | null
          tipo_chave_pix: string | null
          trocar_senha: boolean | null
          ultima_venda_em: string | null
          ultimo_acesso_em: string | null
          ultimo_pagamento_em: string | null
          usuario_id: string | null
          vendas_disponiveis: number | null
          vendido: number | null
          whatsapp: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influenciadores_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_tarefas: {
        Row: {
          anexos: number | null
          atrasada: boolean | null
          atualizado_em: string | null
          busca: string | null
          comentarios: number | null
          concluida_em: string | null
          criado_em: string | null
          criado_por: string | null
          criado_por_nome: string | null
          descricao: string | null
          id: string | null
          impedida_em: string | null
          impedida_por: string | null
          impedida_por_nome: string | null
          impedimento: string | null
          numero: number | null
          prazo: string | null
          prioridade: Database["public"]["Enums"]["prioridade_tarefa"] | null
          responsaveis: Json | null
          responsaveis_ids: string[] | null
          status: Database["public"]["Enums"]["status_tarefa"] | null
          titulo: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tarefas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefas_impedida_por_fkey"
            columns: ["impedida_por"]
            isOneToOne: false
            referencedRelation: "perfis"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      registrar_carrinho: {
        Args: { p: Json }
        Returns: Json
      }
      registrar_pedido_carrinho: {
        Args: { p: Json }
        Returns: string
      }
      reservar_envios_carrinho: {
        Args: { p_limite?: number }
        Returns: {
          codigo_link: string
          da_rotina: string | null
          do_carrinho: string
          envio_id: string
          para: string
          por_canal: Database["public"]["Enums"]["carrinho_canal"]
          tentativa: number
          em_teste: boolean
        }[]
      }
      atualizar_situacao_carrinhos: {
        Args: never
        Returns: number
      }
      concluir_envio_carrinho: {
        Args: { p: Json; p_envio_id: string }
        Returns: Database["public"]["Enums"]["carrinho_envio_status"]
      }
      preparar_envio_manual_carrinho: {
        Args: { p_canal: Database["public"]["Enums"]["carrinho_canal"]; p_carrinho_id: string; p_rotina_id?: string }
        Returns: Json
      }
      abrir_conversa_carrinho: {
        Args: { p_carrinho_id: string; p_chatid?: string }
        Returns: Json
      }
      marcar_carrinho: {
        Args: { p_acao: string; p_carrinho_id: string }
        Returns: Database["public"]["Enums"]["carrinho_status"]
      }
      registrar_clique_carrinho: {
        Args: { p_codigo: string; p_contar?: boolean }
        Returns: Json
      }
      avisar_carrinhos_abandonados: {
        Args: { p_minutos?: number }
        Returns: number
      }
      resumo_carrinhos: {
        Args: { p_dias?: number }
        Returns: Json
      }
      ligar_automacoes_carrinho: {
        Args: { p_ligar: boolean }
        Returns: boolean
      }
      definir_modo_teste_carrinho: {
        Args: { p_ligado: boolean }
        Returns: boolean
      }
      ligar_rotina_carrinho: {
        Args: { p_ligar: boolean; p_rotina_id: string }
        Returns: boolean
      }
      guardar_segredo_email: {
        Args: { p_nome: string; p_valor: string }
        Returns: undefined
      }
      salvar_chave_resend: {
        Args: { p_chave: string }
        Returns: undefined
      }
      desconectar_resend: {
        Args: never
        Returns: undefined
      }
      estado_segredos_email: {
        Args: never
        Returns: Json
      }
      credenciais_email: {
        Args: never
        Returns: {
          api_key: string
          shopify_webhook_secret: string
          token_descadastro: string
          webhook_secret: string
        }[]
      }
      ligar_automacoes_email: {
        Args: { p_ligar: boolean }
        Returns: undefined
      }
      definir_modo_teste_email: {
        Args: { p_ligado: boolean }
        Returns: undefined
      }
      ligar_rotina_email: {
        Args: { p_ligar: boolean; p_rotina_id: string }
        Returns: undefined
      }
      registrar_consentimento_email: {
        Args: { p_aceitou: boolean; p_cliente_id: string; p_nota: string }
        Returns: undefined
      }
      descadastrar_email: {
        Args: { p_cliente_id: string; p_email: string; p_origem: string }
        Returns: string
      }
      registrar_consentimento_shopify: {
        Args: { p_itens: Json }
        Returns: number
      }
      email_publico: {
        Args: { p_filtro?: Json }
        Returns: {
          cliente_id: string
          consentimento: Database["public"]["Enums"]["email_consentimento"]
          email: string
          gasto: number
          motivo: string | null
          nome: string
          pedidos: number
          primeira_compra: string
          primeiro_nome: string
          ultima_compra: string
        }[]
      }
      contar_publico_email: {
        Args: { p_filtro?: Json }
        Returns: Json
      }
      agendar_campanha_email: {
        Args: { p_campanha_id: string; p_modo_teste_esperado: boolean; p_quando?: string; p_versao: string }
        Returns: undefined
      }
      garantir_chave_descadastro_email: {
        Args: { p_valor: string }
        Returns: string
      }
      criar_campanha_da_rotina_email: {
        Args: { p_fila_ids: string[]; p_manual: boolean; p_rotina_id: string }
        Returns: string | null
      }
      remover_bloqueados_campanha_email: {
        Args: { p_campanha_id: string }
        Returns: {
          email: string
          resend_contato_id: string | null
        }[]
      }
      cancelar_fila_rotina_email: {
        Args: { p_rotina_id?: string }
        Returns: number
      }
      campanha_pode_sair_email: {
        Args: { p_campanha_id: string }
        Returns: string | null
      }
      salvar_rascunho_campanha_email: {
        Args: { p_campanha_id: string | null; p_dados: Json; p_versao_base: string | null }
        Returns: Json
      }
      versao_campanha_email: {
        Args: { p_campanha_id: string }
        Returns: string
      }
      cancelar_campanha_email: {
        Args: { p_campanha_id: string }
        Returns: undefined
      }
      campanhas_email_para_processar: {
        Args: never
        Returns: Database["public"]["Tables"]["email_campanhas"]["Row"][]
      }
      preparar_destinatarios_campanha_email: {
        Args: { p_campanha_id: string }
        Returns: Json
      }
      candidatos_rotina_email: {
        Args: { p_modo?: string; p_rotina_id: string }
        Returns: {
          cliente_id: string
          disparado_em: string
          email: string
          ja_na_fila: boolean
          motivo: string | null
          nome: string
          primeiro_nome: string
          referencia: string
        }[]
      }
      varrer_rotinas_email: {
        Args: never
        Returns: number
      }
      executar_rotina_email_agora: {
        Args: { p_rotina_id: string }
        Returns: number
      }
      itens_fila_email_para_enviar: {
        Args: { p_limite?: number }
        Returns: {
          acao: string
          assunto: string
          cliente_id: string
          email: string
          fila_id: string
          gatilho: Database["public"]["Enums"]["email_gatilho"]
          html: string
          manual: boolean
          motivo: string | null
          preview_texto: string
          primeira_tentativa_em: string | null
          primeiro_nome: string
          proximo: string | null
          rotina_id: string
        }[]
      }
      marcar_item_fila_email: {
        Args: {
          p_campanha_id?: string
          p_fila_id: string
          p_motivo?: string
          p_proximo?: string
          p_resend_email_id?: string
          p_status: Database["public"]["Enums"]["email_fila_status"]
        }
        Returns: boolean
      }
      registrar_evento_email: {
        Args: { p: Json }
        Returns: boolean
      }
      anotar_contato_resend_email: {
        Args: { p_campanha_id: string; p_cliente_id: string; p_contato_id: string; p_criado_pelo_crm?: boolean; p_email: string }
        Returns: undefined
      }
      contatos_resend_para_remover: {
        Args: { p_limite?: number }
        Returns: {
          cliente_id: string
          criado_pelo_crm: boolean
          resend_contato_id: string
          resend_email: string
        }[]
      }
      contato_resend_removido_email: {
        Args: { p_cliente_id: string }
        Returns: undefined
      }
      cliente_da_compra_shopify: {
        Args: { p_cliente: Json }
        Returns: Json
      }
      criar_lista_de_colecoes: {
        Args: { p_colecoes: string[]; p_desde?: string; p_nome: string; p_sem_compra_dias?: number }
        Returns: Json
      }
      gosto_do_cliente: {
        Args: { p_cliente_id: string }
        Returns: {
          colecao_id: string
          garrafas: number
          pedidos: number
          tipo: Database["public"]["Enums"]["tipo_colecao"]
          titulo: string
          ultima_compra: string
        }[]
      }
      produtos_shopify_para_ler: {
        Args: { p_horas?: number; p_limite?: number }
        Returns: string[]
      }
      publico_por_colecoes: {
        Args: { p_colecoes: string[]; p_desde?: string; p_sem_compra_dias?: number }
        Returns: {
          cidade: string | null
          cliente_id: string
          colecoes: string[]
          email: string | null
          garrafas: number
          nome: string
          pedidos: number
          pedidos_na_loja: number
          recebe_campanha: boolean
          uf: string | null
          ultima_compra: string
          ultima_na_loja: string
          whatsapp: string | null
        }[]
      }
      ranking_colecoes: {
        Args: { p_desde?: string }
        Returns: {
          colecao_id: string
          compradores: number
          garrafas: number
          pedidos: number
          produtos: number
          tipo: Database["public"]["Enums"]["tipo_colecao"]
          titulo: string
          ultima_compra: string | null
        }[]
      }
      registrar_colecoes_shopify: {
        Args: { p_colecoes: Json }
        Returns: number
      }
      registrar_compras_shopify: {
        Args: { p_compras: Json }
        Returns: Json
      }
      registrar_produtos_shopify: {
        Args: { p_produtos: Json }
        Returns: number
      }
      ajustar_estoque_olist_item: {
        Args: {
          p_item_id: string
          p_motivo: string
          p_pedido_id: string
          p_produto_id: string
          p_quantidade: number
        }
        Returns: undefined
      }
      avisar_estoque_olist: {
        Args: { p_texto: string; p_titulo: string }
        Returns: undefined
      }
      componentes_olist: {
        Args: { p_produto_id: string }
        Returns: {
          olist_id: number
          quantidade: number
        }[]
      }
      estoque_olist_efetivo: { Args: { p_olist_id: number }; Returns: number }
      estoque_olist_produto: { Args: { p_produto_id: string }; Returns: number }
      devolver_estoque_olist_pre_venda: {
        Args: { p_pre_venda_id: string }
        Returns: Json
      }
      estoque_olist_baixado_pre_venda: {
        Args: { p_pre_venda_id: string }
        Returns: {
          nome: string
          olist_id: number
          unidades: number
        }[]
      }
      estoques_olist_produtos: {
        Args: { p_produto_ids: string[] }
        Returns: {
          estoque: number
          produto_id: string
        }[]
      }
      produtos_olist_em_uso: { Args: never; Returns: number[] }
      reservar_leitura_estoque_olist: {
        Args: { p_idade_segundos?: number; p_ids: number[] }
        Returns: number[]
      }
      reservar_movimentos_olist: {
        Args: { p_limite?: number }
        Returns: Database["public"]["Tables"]["movimentos_estoque_olist"]["Row"][]
      }
      resolver_movimento_olist: {
        Args: { p_acao: string; p_id: number }
        Returns: undefined
      }
      travar_estoque_olist: {
        Args: { p_produto_ids: string[] }
        Returns: undefined
      }
      vencer_caixas_vip: { Args: never; Returns: number }
      abrir_conversa_campanha: {
        Args: { p_chatid?: string; p_envio_id: number }
        Returns: Json
      }
      abrir_conversa_whatsapp: {
        Args: { p_chatid?: string; p_nome?: string; p_whatsapp: string }
        Returns: Json
      }
      adicionar_contatos_campanha: {
        Args: { p_campanha_id: string; p_contatos: Json }
        Returns: number
      }
      adicionar_lista_campanha: {
        Args: {
          p_apos?: string
          p_campanha_id: string
          p_ddd?: string
          p_lista_id: string
        }
        Returns: Json
      }
      alterar_status_atendimento: {
        Args: {
          p_id: string
          p_status: Database["public"]["Enums"]["status_atendimento"]
        }
        Returns: undefined
      }
      aplicar_conta_fixa_aos_pendentes: {
        Args: { p_conta_fixa_id: string }
        Returns: number
      }
      assumir_atendimento: { Args: { p_id: string }; Returns: undefined }
      atualizar_resumo_leads: {
        Args: { p_pastas?: string[] }
        Returns: undefined
      }
      atualizar_status_envios_campanha: {
        Args: { p_status: Json }
        Returns: undefined
      }
      atualizar_status_whatsapp: {
        Args: {
          p_messageids: string[]
          p_status: Database["public"]["Enums"]["status_mensagem_whatsapp"]
        }
        Returns: number
      }
      cep_tem_frete_vip: { Args: { p_cep: string }; Returns: boolean }
      concluir_importacao_leads: {
        Args: { p_lista_id: string }
        Returns: undefined
      }
      confirmar_campanha: { Args: { p_campanha_id: string }; Returns: Json }
      contatos_campanha_24h: { Args: never; Returns: number }
      publico_listas_campanha: {
        Args: { p_ddds?: string[]; p_lista_ids: string[] }
        Returns: Json
      }
      cotar_frete_pedido: {
        Args: { p_pedido_id: string; p_valor: number }
        Returns: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas: number
          criado_em: string
          criado_por: string | null
          desconto: number
          endereco_entrega: Json | null
          forma_pagamento: string | null
          frete: Database["public"]["Enums"]["situacao_frete"] | null
          id: string
          numero: number
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"]
          pago_em: string | null
          pre_venda_id: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"]
          status_pagamento: Database["public"]["Enums"]["status_pagamento"]
          subtotal: number
          taxa_entrega: number
          total: number
          ultima_cobranca_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      adicionar_itens_pre_venda: {
        Args: { p_itens: Json; p_pedido_id: string; p_pre_venda_id: string }
        Returns: Json
      }
      alterar_itens_caixa: {
        Args: { p_itens: Json; p_pedido_id: string }
        Returns: Json
      }
      caixa_do_whatsapp: { Args: { p_whatsapp: string }; Returns: Json }
      caixa_publica: { Args: { p_pedido_id: string }; Returns: Json }
      anonimizar_cliente: { Args: { p_cliente_id: string }; Returns: Json }
      conferir_codigo_link: {
        Args: {
          p_codigo_hash: string
          p_dias?: number
          p_token_hash: string
          p_whatsapp: string
        }
        Returns: Json
      }
      descartar_codigo_link: { Args: { p_id: string }; Returns: undefined }
      emitir_codigo_link: {
        Args: { p_codigo_hash: string; p_ip_hash?: string; p_whatsapp: string }
        Returns: Json
      }
      encerrar_sessao_link: { Args: { p_token_hash: string }; Returns: undefined }
      whatsapp_da_sessao_link: { Args: { p_token_hash: string }; Returns: string }
      whatsapp_do_pedido: { Args: { p_pedido_id: string }; Returns: string }
      fechar_caixa: { Args: { p_pedido_id: string }; Returns: undefined }
      conciliar_lotes: { Args: { p_cerveja_id: string }; Returns: number }
      baixas_dos_lotes_a_conferir: {
        Args: never
        Returns: {
          agora: string
          desde: string | null
          quantas: number
        }[]
      }
      conferir_vendas_das_baixas_dos_lotes: {
        Args: { p_ate: string }
        Returns: number
      }
      gravar_itens_do_pedido_erp: {
        Args: {
          p_itens: Json
          p_numero_ecommerce: string | null
          p_pedido_id: number
        }
        Returns: boolean
      }
      caixa_vip_do_produto_olist: {
        Args: { p_olist_id: number }
        Returns: {
          a_caminho: number
          na_olist: number
        }[]
      }
      concluir_balanco_dos_lotes: {
        Args: {
          p_estoque_antes: number | null
          p_estoque_depois: number | null
          p_id: number
          p_id_lancamento: number | null
          p_observacao: string | null
        }
        Returns: undefined
      }
      falhar_balanco_dos_lotes: {
        Args: {
          p_erro: string
          p_estoque_antes?: number | null
          p_estoque_depois?: number | null
          p_id: number
          p_id_lancamento?: number | null
          p_observacao?: string | null
          p_status: string
        }
        Returns: undefined
      }
      iniciar_balanco_dos_lotes: {
        Args: { p_cerveja_id: string; p_contagem: Json }
        Returns: Json
      }
      registrar_cancelamento_do_pedido: {
        Args: { p_pedido_id: number; p_teste?: boolean }
        Returns: string
      }
      gravar_itens_do_cancelamento: {
        Args: { p_id: string; p_itens: Json; p_numero_ecommerce: string | null }
        Returns: boolean
      }
      marcar_cancelamento_em_transito: {
        Args: { p_id: string }
        Returns: undefined
      }
      marcar_cancelamento_sem_devolucao: {
        Args: { p_id: string; p_motivo: string }
        Returns: undefined
      }
      iniciar_devolucao_do_cancelamento: {
        Args: { p_destinos?: Json; p_id: string }
        Returns: Json
      }
      concluir_devolucao_do_cancelamento: {
        Args: { p_estoques: Json; p_id: string }
        Returns: undefined
      }
      falhar_devolucao_do_cancelamento: {
        Args: { p_erro: string; p_estoques?: Json | null; p_id: string; p_status: string }
        Returns: undefined
      }
      enfileirar_aviso_cancelamento: {
        Args: { p_id: string; p_payload: Json; p_tipo: string }
        Returns: string | null
      }
      lotes_para_devolucao: {
        Args: { p_id: string }
        Returns: Json
      }
      unidades_do_cancelamento: {
        Args: { p_itens: Json }
        Returns: {
          nome: string
          olist_id: number
          quantidade: number
          sku: string
        }[]
      }
      enfileirar_aviso_lote: {
        Args: { p_alerta_id: string; p_payload: Json; p_tipo: string; p_tratativa_id: string | null }
        Returns: string
      }
      gerar_alertas_de_validade: {
        Args: never
        Returns: {
          cerveja_id: string | null
          cerveja_nome: string
          criado_em: string
          criado_por: string | null
          dias: number
          evento_id: string | null
          faixa: string
          id: string
          lote: string
          lote_id: string | null
          olist_id: number | null
          quantidade: number | null
          sku: string | null
          teste: boolean
          validade: string
        }[]
        SetofOptions: {
          from: "*"
          to: "lote_alertas"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      concluir_cobranca_cartao: {
        Args: { p_cobranca_id: string; p_dados: Json }
        Returns: undefined
      }
      concluir_cobranca_pix: {
        Args: { p_cobranca_id: string; p_dados: Json }
        Returns: undefined
      }
      aplicar_frete_calculado: {
        Args: { p_cep: string; p_pedido_id: string; p_resultado: Json; p_unidades: number }
        Returns: Json
      }
      credenciais_shopify: {
        Args: never
        Returns: {
          access_token: string | null
          client_id: string
          client_secret: string | null
          loja: string
          token_expira_em: string | null
        }[]
      }
      desconectar_shopify: { Args: never; Returns: undefined }
      frete_a_calcular: {
        Args: { p_forcar?: boolean; p_pedido_id: string }
        Returns: Json
      }
      gravar_token_shopify: {
        Args: { p_escopos?: string; p_expira_em: string; p_token: string }
        Returns: undefined
      }
      salvar_conexao_shopify: {
        Args: {
          p_client_id: string
          p_client_secret: string
          p_escopos: string
          p_loja: string
          p_loja_nome: string
          p_token: string
          p_token_expira_em: string
        }
        Returns: undefined
      }
      status_shopify: { Args: never; Returns: Json }
      bloquear_comissao_influenciador: {
        Args: { p_bloquear: boolean; p_motivo?: string; p_venda_id: string }
        Returns: undefined
      }
      desfazer_pagamento_influenciador: { Args: { p_pagamento_id: string }; Returns: undefined }
      meu_influenciador_id: { Args: never; Returns: string }
      portal_atualizar_dados: { Args: { p_dados: Json }; Returns: undefined }
      portal_influenciador: { Args: never; Returns: Json }
      portal_pagamentos: { Args: never; Returns: Json }
      portal_registrar_acesso: { Args: never; Returns: undefined }
      portal_resumo: { Args: { p_fim: string; p_inicio: string }; Returns: Json }
      portal_senha_definida: { Args: never; Returns: undefined }
      portal_vendas: {
        Args: { p_fim?: string; p_inicio?: string; p_pagina?: number; p_por_pagina?: number; p_situacao?: string }
        Returns: Json
      }
      ranking_influenciadores: {
        Args: { p_fim: string; p_inicio: string; p_limite?: number }
        Returns: {
          comissao: number
          cupom: string
          influenciador_id: string
          instagram: string
          nome: string
          pedidos: number
          vendido: number
        }[]
      }
      registrar_pagamento_influenciador: {
        Args: { p_ajuste?: number; p_ajuste_motivo?: string; p_influenciador_id: string; p_observacoes?: string; p_pago_em?: string }
        Returns: string
      }
      registrar_contato_prospecto: {
        Args: {
          p_canal: string
          p_etapa?: Database["public"]["Enums"]["etapa_prospeccao"]
          p_feito_em?: string
          p_nota?: string
          p_prospecto_id: string
          p_resposta: string
          p_retornar_em?: string
        }
        Returns: string
      }
      registrar_venda_influenciador: { Args: { p_venda: Json }; Returns: Json }
      resumo_influenciadores: {
        Args: { p_fim: string; p_influenciador_id?: string; p_inicio: string }
        Returns: Json
      }
      status_da_comissao: {
        Args: { p_cancelado: boolean; p_status_financeiro: string }
        Returns: Database["public"]["Enums"]["status_comissao"]
      }
      vincular_acesso_influenciador: { Args: { p_influenciador_id: string; p_usuario_id: string }; Returns: undefined }
      cpf_valido: { Args: { p_cpf: string }; Returns: boolean }
      pedir_nota_vip_olist: {
        Args: { p_confirmado?: boolean; p_pedido: string }
        Returns: undefined
      }
      vincular_produto_olist: {
        Args: { p_olist_id: number; p_olist_kit?: Json; p_produto_id: string }
        Returns: Json
      }
      unidades_para_frete: { Args: { p_pedido_id: string }; Returns: number }
      credenciais_mercado_pago: {
        Args: never
        Returns: {
          access_token: string
          conta_id: string
          segredo_webhook: string
        }[]
      }
      desconectar_mercado_pago: { Args: never; Returns: undefined }
      preparar_cobranca_cartao: {
        Args: { p_pedido_id: string; p_taxa_loja?: number; p_valor_esperado?: number }
        Returns: Json
      }
      preparar_cobranca_pix: {
        Args: { p_pedido_id: string; p_validade_minutos?: number }
        Returns: Json
      }
      quitar_pedido_pix: { Args: { p_pedido_id: string }; Returns: boolean }
      registrar_status_pix: {
        Args: {
          p_cobranca_id: string | null
          p_detalhe?: string | null
          p_mp_pagamento_id: string
          p_pago_em?: string | null
          p_status_mp: string
          p_valor_pago?: number | null
        }
        Returns: Json
      }
      salvar_cartao_mercado_pago: {
        Args: { p_acrescimo: number; p_ativo: boolean; p_parcelas_max: number; p_public_key: string }
        Returns: undefined
      }
      salvar_conexao_mercado_pago: {
        Args: { p_conta: Json; p_segredo_webhook: string; p_token: string }
        Returns: undefined
      }
      status_mercado_pago: { Args: never; Returns: Json }
      credenciais_marketplace: {
        Args: { p_canal: string }
        Returns: {
          access_expira_em: string
          access_token: string
          client_id: string
          conta_id: string
          refresh_expira_em: string
          refresh_token: string
          segredo: string
        }[]
      }
      credenciais_whatsapp_oficial: {
        Args: never
        Returns: {
          app_id: string
          app_secret: string
          phone_number_id: string
          token: string
          token_verificacao: string
          waba_id: string
        }[]
      }
      criar_pedido: {
        Args: {
          p_canal?: Database["public"]["Enums"]["canal_venda"]
          p_cliente_id: string
          p_desconto?: number
          p_endereco?: Json
          p_itens: Json
          p_observacoes?: string
          p_origem?: Database["public"]["Enums"]["origem_pedido"]
          p_pre_venda_id?: string
          p_taxa_entrega?: number
        }
        Returns: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas: number
          criado_em: string
          criado_por: string | null
          desconto: number
          endereco_entrega: Json | null
          forma_pagamento: string | null
          frete: Database["public"]["Enums"]["situacao_frete"] | null
          id: string
          numero: number
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"]
          pago_em: string | null
          pre_venda_id: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"]
          status_pagamento: Database["public"]["Enums"]["status_pagamento"]
          subtotal: number
          taxa_entrega: number
          total: number
          ultima_cobranca_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      criar_tarefa: {
        Args: { p_dados: Json; p_responsaveis: string[] }
        Returns: Json
      }
      ddd_do_whatsapp: { Args: { p_whatsapp: string }; Returns: string }
      ddds_dos_leads: {
        Args: { p_lista_id?: string; p_pasta_id?: string }
        Returns: {
          ddd: string
          numeros: number
        }[]
      }
      definir_empresas_do_vendedor: {
        Args: {
          p_fornecedor_ids?: string[]
          p_novas_empresas?: string[]
          p_vendedor_id: string
        }
        Returns: undefined
      }
      desconectar_marketplace: { Args: { p_canal: string }; Returns: undefined }
      desconectar_olist: { Args: never; Returns: undefined }
      desconectar_whatsapp_oficial: { Args: never; Returns: undefined }
      destravar_rotina_campanhas: { Args: never; Returns: undefined }
      editar_itens_caixa: {
        Args: { p_itens: Json; p_novos?: Json; p_pedido_id: string }
        Returns: Json
      }
      eh_admin: { Args: never; Returns: boolean }
      eh_membro_equipe: { Args: never; Returns: boolean }
      endereco_do_cliente: {
        Args: { p_cliente: Database["public"]["Tables"]["clientes"]["Row"] }
        Returns: Json
      }
      excluir_categoria_financeira: {
        Args: { p_id: string }
        Returns: undefined
      }
      excluir_pedido: { Args: { p_pedido_id: string }; Returns: undefined }
      excluir_pre_venda: {
        Args: { p_com_pedidos?: boolean; p_pre_venda_id: string }
        Returns: number
      }
      exportar_numeros_leads: {
        Args: {
          p_apos?: string
          p_ddd?: string
          p_limite?: number
          p_lista_id?: string
          p_pasta_id?: string
        }
        Returns: Json
      }
      faturamento_por_mes: {
        Args: { p_fim: string; p_inicio: string }
        Returns: {
          mes: string
          pedidos: number
          valor: number
        }[]
      }
      gerar_contas_fixas:{ Args: { p_competencia: string }; Returns: number }
      guardar_segredo_whatsapp_oficial: {
        Args: { p_descricao: string; p_nome: string; p_valor: string }
        Returns: undefined
      }
      hoje_brasilia: { Args: never; Returns: string }
      identificar_cliente_pre_venda: {
        Args: { p_whatsapp: string }
        Returns: Json
      }
      importar_leads: {
        Args: { p_leads: Json; p_lista_id: string }
        Returns: number
      }
      importar_pedido_shopify: { Args: { p_pedido: Json }; Returns: string }
      marcar_etiqueta_atendimento: {
        Args: {
          p_atendimento_id: string
          p_etiqueta_id: string
          p_marcar: boolean
        }
        Returns: undefined
      }
      marcar_resumo_leads_pendente: {
        Args: { p_pastas: string[] }
        Returns: undefined
      }
      metricas_painel: {
        Args: { p_fim: string; p_inicio: string }
        Returns: Json
      }
      normalizar_whatsapp: { Args: { p_numero: string }; Returns: string }
      ordem_status_whatsapp: {
        Args: {
          p_status: Database["public"]["Enums"]["status_mensagem_whatsapp"]
        }
        Returns: number
      }
      pedido_json: { Args: { p_pedido_id: string }; Returns: Json }
      preparar_envio_whatsapp: {
        Args: { p_atendimento_id: string; p_midia?: Json; p_texto: string }
        Returns: Json
      }
      previa_mensagem_whatsapp: {
        Args: { p_texto: string; p_tipo: string }
        Returns: string
      }
      processar_resumo_leads: { Args: never; Returns: undefined }
      receita_semanal: {
        Args: { p_semanas?: number }
        Returns: {
          canal: Database["public"]["Enums"]["canal_venda"]
          pedidos: number
          semana: string
          total: number
        }[]
      }
      registrar_cobranca: {
        Args: { p_pedido_id: string }
        Returns: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas: number
          criado_em: string
          criado_por: string | null
          desconto: number
          endereco_entrega: Json | null
          forma_pagamento: string | null
          frete: Database["public"]["Enums"]["situacao_frete"] | null
          id: string
          numero: number
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"]
          pago_em: string | null
          pre_venda_id: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"]
          status_pagamento: Database["public"]["Enums"]["status_pagamento"]
          subtotal: number
          taxa_entrega: number
          total: number
          ultima_cobranca_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      conferir_caso_ml: {
        Args: { p_id: string; p_nota?: string | null }
        Returns: undefined
      }
      gravar_caso_ml: {
        Args: { p_caso: Json; p_historico?: boolean }
        Returns: undefined
      }
      reabrir_caso_ml: {
        Args: { p_id: string }
        Returns: undefined
      }
      gravar_venda_ml: {
        Args: { p_itens: Json; p_venda: Json }
        Returns: undefined
      }
      ml_resultado_por_produto: {
        Args: { p_fim: string; p_inicio: string }
        Returns: {
          custo: number | null
          custo_unitario: number | null
          frete: number
          olist_id: number | null
          resultado: number | null
          sem_custo: boolean
          sku: string
          tarifas: number
          titulo: string
          ultima_venda: string
          unidades: number
          vendas: number
          vendas_com_prejuizo: number
          vendido: number
        }[]
      }
      registrar_avisos_prejuizo: {
        Args: { p_mensagem: string; p_venda_id: number }
        Returns: Database["public"]["Tables"]["ml_avisos_prejuizo"]["Row"][]
      }
      registrar_alerta_ml: {
        Args: {
          p_chave: string
          p_criado_por?: string | null
          p_link: string | null
          p_payload: Json
          p_recurso: string | null
          p_tipo: string
          p_titulo: string
        }
        Returns: string | null
      }
      registrar_evento: {
        Args: {
          p_entidade: string
          p_entidade_id: string
          p_payload: Json
          p_tipo: string
        }
        Returns: string
      }
      registrar_evento_tarefa: {
        Args: {
          p_dados?: Json
          p_tarefa_id: string
          p_texto?: string
          p_tipo: string
        }
        Returns: undefined
      }
      registrar_mensagem_whatsapp: { Args: { p: Json }; Returns: Json }
      registrar_pedido_pre_venda: {
        Args: {
          p_atualizar_endereco?: boolean
          p_cliente: Json
          p_itens: Json
          p_observacoes?: string
          p_slug: string
        }
        Returns: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          cliente_id: string
          cobrancas_enviadas: number
          criado_em: string
          criado_por: string | null
          desconto: number
          endereco_entrega: Json | null
          forma_pagamento: string | null
          frete: Database["public"]["Enums"]["situacao_frete"] | null
          id: string
          numero: number
          observacoes: string | null
          origem: Database["public"]["Enums"]["origem_pedido"]
          pago_em: string | null
          pre_venda_id: string | null
          shopify_order_id: string | null
          status: Database["public"]["Enums"]["status_pedido"]
          status_pagamento: Database["public"]["Enums"]["status_pagamento"]
          subtotal: number
          taxa_entrega: number
          total: number
          ultima_cobranca_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      registrar_resposta_campanha: {
        Args: {
          p_contexto?: string
          p_quando: string
          p_saiu: boolean
          p_texto: string
          p_wa_id: string
        }
        Returns: undefined
      }
      renomear_categoria_financeira: {
        Args: { p_id: string; p_nome: string }
        Returns: undefined
      }
      reservar_envios_campanha: {
        Args: { p_campanha_id: string; p_limite: number }
        Returns: {
          id: number
          nome: string
          tentativas: number
          whatsapp: string
        }[]
      }
      resumo_ceps_frete_vip: { Args: never; Returns: Json }
      resumo_produtos_vendidos: {
        Args: {
          p_canal?: Database["public"]["Enums"]["canal_venda"]
          p_fim?: string
          p_inicio?: string
          p_pre_venda_id?: string
          p_status_pagamento?: Database["public"]["Enums"]["status_pagamento"]
        }
        Returns: {
          descricao: string
          estilo: string
          pedidos: number
          produto_id: string
          quantidade: number
          total: number
        }[]
      }
      salvar_credenciais_marketplace: {
        Args: { p_canal: string; p_client_id: string; p_segredo: string }
        Returns: undefined
      }
      salvar_conexao_olist: {
        Args: {
          p_access_expira_em: string
          p_access_token: string
          p_refresh_expira_em: string
          p_refresh_token: string
        }
        Returns: undefined
      }
      salvar_lead_whatsapp: {
        Args: { p_contato_id: string; p_pasta_id?: string }
        Returns: string
      }
      salvar_pre_venda: {
        Args: { p_dados: Json; p_id?: string; p_itens: Json }
        Returns: {
          atualizado_em: string
          canal: Database["public"]["Enums"]["canal_venda"]
          criado_em: string
          criado_por: string | null
          descricao: string | null
          encerra_em: string | null
          id: string
          previsao_entrega: string | null
          slug: string
          status: Database["public"]["Enums"]["status_pre_venda"]
          taxa_entrega: number
          titulo: string
        }
        SetofOptions: {
          from: "*"
          to: "pre_vendas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      salvar_whatsapp_oficial: {
        Args: {
          p_app_id: string
          p_app_secret: string
          p_phone_number_id: string
          p_token: string
          p_waba_id: string
        }
        Returns: undefined
      }
      situacao_erp_conta_venda: {
        Args: { p_situacao: number }
        Returns: boolean
      }
      somente_digitos: { Args: { p_texto: string }; Returns: string }
      status_integracao_olist: { Args: never; Returns: Json }
      status_marketplaces: { Args: never; Returns: Json }
      status_whatsapp_oficial: { Args: never; Returns: Json }
      substituir_ceps_frete_vip: {
        Args: { p_arquivo?: string; p_faixas: Json }
        Returns: Json
      }
      transferir_atendimento: {
        Args: { p_id: string; p_para: string }
        Returns: undefined
      }
      travar_campanha: { Args: { p_campanha_id: string }; Returns: boolean }
      travar_rotina_campanhas: { Args: never; Returns: boolean }
      vendas_crm_por_dia: {
        Args: {
          p_canal: Database["public"]["Enums"]["canal_venda"]
          p_fim: string
          p_inicio: string
        }
        Returns: {
          dia: string
          pedidos: number
          valor: number
        }[]
      }
      vendas_erp_por_canal: {
        Args: { p_fim: string; p_inicio: string }
        Returns: {
          canal: string
          pedidos: number
          valor: number
        }[]
      }
      vendas_erp_por_dia: {
        Args: { p_fim: string; p_inicio: string }
        Returns: {
          canal: string
          dia: string
          pedidos: number
          valor: number
        }[]
      }
      whatsapp_canonico: { Args: { p_numero: string }; Returns: string }
    }
    Enums: {
      carrinho_canal: "whatsapp" | "email"
      carrinho_envio_status: "enviando" | "enviado" | "aguardando" | "pulado" | "falhou"
      carrinho_status: "aberto" | "recuperado" | "perdido" | "substituido" | "ignorado" | "concluido"
      email_campanha_status: "rascunho" | "agendada" | "enviando" | "enviada" | "falhou" | "cancelada"
      email_consentimento: "inscrito" | "nao_inscrito" | "pendente" | "recusou"
      email_evento_tipo: "enviado" | "entregue" | "atrasado" | "aberto" | "clicado" | "bounce" | "spam" | "descadastro" | "falhou" | "suprimido"
      email_fila_status: "pendente" | "em_campanha" | "enviado" | "pulado" | "falhou"
      email_gatilho: "novo_cliente" | "primeira_compra" | "compra_concluida" | "sem_comprar" | "agenda"
      email_origem: "manual" | "rotina"
      email_status: "ativo" | "bounce" | "spam"
      canal_venda: "grupo_vip" | "whatsapp" | "loja" | "shopify" | "app"
      direcao_mensagem: "entrada" | "saida"
      etapa_prospeccao:
        | "a_contatar"
        | "aguardando"
        | "em_conversa"
        | "fechado"
        | "recusou"
        | "arquivado"
      natureza_financeira: "pagar" | "receber"
      origem_cliente: "manual" | "pre_venda" | "shopify" | "app" | "importacao"
      origem_pedido: "link" | "manual" | "shopify" | "app" | "api"
      papel_usuario: "admin" | "equipe"
      prioridade_tarefa: "baixa" | "media" | "alta" | "urgente"
      situacao_caixa: "aberta" | "fechada"
      situacao_frete: "vip" | "a_cotar" | "cotado"
      tipo_colecao: "estilo" | "cervejaria" | "tema" | "ignorar"
      status_atendimento:
        | "fila"
        | "em_atendimento"
        | "aguardando_cliente"
        | "resolvido"
      status_campanha:
        | "preparando"
        | "aguardando_aprovacao"
        | "agendada"
        | "enviando"
        | "pausada"
        | "concluida"
        | "recusada"
        | "cancelada"
        | "falhou"
      status_conta: "pendente" | "paga" | "cancelada"
      status_envio_campanha:
        | "pendente"
        | "enviando"
        | "enviada"
        | "entregue"
        | "lida"
        | "falhou"
        | "ignorada"
      status_evento: "pendente" | "enviado" | "erro" | "ignorado"
      status_lista_leads: "importando" | "pronta"
      status_movimento_olist:
        | "pendente"
        | "enviando"
        | "enviado"
        | "erro"
        | "conferir"
        | "ignorado"
        | "cancelado"
      status_mensagem_whatsapp:
        | "enviando"
        | "enviada"
        | "entregue"
        | "lida"
        | "falhou"
      status_pagamento: "pendente" | "cobrado" | "pago" | "estornado"
      status_pedido:
        | "novo"
        | "confirmado"
        | "separado"
        | "entregue"
        | "cancelado"
      status_comissao: "pendente" | "aprovada" | "paga" | "cancelada"
      status_influenciador: "ativo" | "pausado" | "encerrado"
      status_pre_venda: "rascunho" | "ativa" | "encerrada"
      status_recebimento: "pendente" | "recebida" | "cancelada"
      status_tarefa: "a_fazer" | "fazendo" | "concluida"
      tipo_conta: "fixa" | "variavel"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      carrinho_canal: ["whatsapp", "email"],
      carrinho_envio_status: ["enviando", "enviado", "aguardando", "pulado", "falhou"],
      carrinho_status: ["aberto", "recuperado", "perdido", "substituido", "ignorado", "concluido"],
      email_campanha_status: ["rascunho", "agendada", "enviando", "enviada", "falhou", "cancelada"],
      email_consentimento: ["inscrito", "nao_inscrito", "pendente", "recusou"],
      email_evento_tipo: ["enviado", "entregue", "atrasado", "aberto", "clicado", "bounce", "spam", "descadastro", "falhou", "suprimido"],
      email_fila_status: ["pendente", "em_campanha", "enviado", "pulado", "falhou"],
      email_gatilho: ["novo_cliente", "primeira_compra", "compra_concluida", "sem_comprar", "agenda"],
      email_origem: ["manual", "rotina"],
      email_status: ["ativo", "bounce", "spam"],
      canal_venda: ["grupo_vip", "whatsapp", "loja", "shopify", "app"],
      direcao_mensagem: ["entrada", "saida"],
      etapa_prospeccao: ["a_contatar", "aguardando", "em_conversa", "fechado", "recusou", "arquivado"],
      natureza_financeira: ["pagar", "receber"],
      origem_cliente: ["manual", "pre_venda", "shopify", "app", "importacao"],
      origem_pedido: ["link", "manual", "shopify", "app", "api"],
      papel_usuario: ["admin", "equipe"],
      prioridade_tarefa: ["baixa", "media", "alta", "urgente"],
      situacao_caixa: ["aberta", "fechada"],
      situacao_frete: ["vip", "a_cotar", "cotado"],
      tipo_colecao: ["estilo", "cervejaria", "tema", "ignorar"],
      status_atendimento: [
        "fila",
        "em_atendimento",
        "aguardando_cliente",
        "resolvido",
      ],
      status_campanha: [
        "preparando",
        "aguardando_aprovacao",
        "agendada",
        "enviando",
        "pausada",
        "concluida",
        "recusada",
        "cancelada",
        "falhou",
      ],
      status_conta: ["pendente", "paga", "cancelada"],
      status_envio_campanha: [
        "pendente",
        "enviando",
        "enviada",
        "entregue",
        "lida",
        "falhou",
        "ignorada",
      ],
      status_evento: ["pendente", "enviado", "erro", "ignorado"],
      status_lista_leads: ["importando", "pronta"],
      status_movimento_olist: [
        "pendente",
        "enviando",
        "enviado",
        "erro",
        "conferir",
        "ignorado",
        "cancelado",
      ],
      status_mensagem_whatsapp: [
        "enviando",
        "enviada",
        "entregue",
        "lida",
        "falhou",
      ],
      status_pagamento: ["pendente", "cobrado", "pago", "estornado"],
      status_pedido: [
        "novo",
        "confirmado",
        "separado",
        "entregue",
        "cancelado",
      ],
      status_comissao: ["pendente", "aprovada", "paga", "cancelada"],
      status_influenciador: ["ativo", "pausado", "encerrado"],
      status_pre_venda: ["rascunho", "ativa", "encerrada"],
      status_recebimento: ["pendente", "recebida", "cancelada"],
      status_tarefa: ["a_fazer", "fazendo", "concluida"],
      tipo_conta: ["fixa", "variavel"],
    },
  },
} as const
